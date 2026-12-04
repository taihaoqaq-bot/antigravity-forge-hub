import { readFileSync,mkdirSync,cpSync,rmSync,existsSync,openSync,closeSync,writeFileSync,unlinkSync } from 'node:fs';
import { join,dirname,isAbsolute,relative,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir,tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { checkForUpdates,compareVersions,createUpdateFetcher,isPackageVersion,projectInfo } from './updates.mjs';
import { atomicJson,installationPaths,maintenancePaths,assertOwnedPath,assertPinnedPath,installPlugin,recoverInterruptedInstall } from './lifecycle.mjs';
import { decodePackage,sha256 } from './package.mjs';
import { verifyRendererReadiness, waitForRuntime } from './runtime-control.mjs';
import { resolveEffectiveProxyUrl } from './proxy.mjs';

function readWorkerLogSummary(paths){
  try{
    const logPath=assertOwnedPath(paths.root,join(paths.data,'update-worker.log'));
    if(!existsSync(logPath))return '';
    const lines=readFileSync(logPath,'utf8').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
    const preferred=[...lines].reverse().find(line=>/^(?:Error|TypeError|SyntaxError|ReferenceError|RangeError|ERR_[A-Z0-9_]+):/i.test(line));
    return (preferred||lines.at(-1)||'').slice(0,180);
  }catch{return '';}
}
function isLockedWorkerDead(paths){
  try{
    const lockPath=assertOwnedPath(paths.root,join(paths.data,'update.lock'));
    if(!existsSync(lockPath))return false;
    const lock=JSON.parse(readFileSync(lockPath,'utf8'));
    if(!Number.isInteger(lock?.pid)||lock.pid<=0||lock.pid===process.pid)return false;
    try{process.kill(lock.pid,0);return false;}catch(e){return e?.code==='ESRCH';}
  }catch{return false;}
}
export function updateStatus(home=homedir(),currentVersion=''){
  const fallbackUrl=`${projectInfo().githubUrl || 'https://github.com/taihaoqaq-bot/antigravity-forge-hub'}/releases`;
  try{
    const paths=maintenancePaths(home),statePath=assertOwnedPath(paths.root,join(paths.data,'update-state.json'));
    let value;
    try { value=JSON.parse(readFileSync(statePath,'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (recoverInterruptedInstall(paths)) {
      const recovered = {status:'rolled-back',version:value?.version,error:'已恢复中断的安装',at:Date.now(),manualOnly:true,releaseUrl:fallbackUrl};
      writeState(paths,recovered);
      return recovered;
    }
    if (!value) return {status:'idle',manualOnly:true,releaseUrl:fallbackUrl};
    if(['preparing','downloading','verifying','installing'].includes(value.status)){
      if(Date.now()-value.at>180000)return{status:'failed',version:value.version,error:'更新超时',manualOnly:true,releaseUrl:fallbackUrl};
      if(Date.now()-value.at>5000&&isLockedWorkerDead(paths)){
        const summary=readWorkerLogSummary(paths);
        return{status:'failed',version:value.version,error:summary?`更新进程异常退出: ${summary}`:'更新进程异常退出',at:value.at,manualOnly:true,releaseUrl:fallbackUrl};
      }
    }
    if(value.status==='completed'&&currentVersion&&value.version&&compareVersions(currentVersion,value.version)>=0){
      try{unlinkSync(assertPinnedPath(paths,statePath));}catch{}
      return{status:'idle',manualOnly:true,releaseUrl:fallbackUrl};
    }
    if(['failed','rolled-back'].includes(value.status)&&((currentVersion&&value.version&&compareVersions(currentVersion,value.version)>=0)||Date.now()-value.at>600000)){
      try{unlinkSync(assertPinnedPath(paths,statePath));}catch{}
      return{status:'idle',manualOnly:true,releaseUrl:fallbackUrl};
    }
    return {manualOnly:true,releaseUrl:fallbackUrl,...value};
  }catch{return{status:'idle',manualOnly:true,releaseUrl:fallbackUrl};}
}
function writeState(paths,value){atomicJson(assertPinnedPath(paths,join(paths.data,'update-state.json')),{...value,at:Date.now()});}
export function updateState(home,value){writeState(maintenancePaths(home),value);}
function updateLock(paths){return assertPinnedPath(paths,join(paths.data,'update.lock'));}
function unlock(paths,nonce){if(!nonce||!paths)return;try{const path=assertOwnedPath(paths.root,join(paths.data,'update.lock'));if(JSON.parse(readFileSync(path,'utf8')).nonce===nonce)unlinkSync(path);}catch{}}
function lockUpdate(paths){
  const path=updateLock(paths),nonce=randomUUID();mkdirSync(paths.data,{recursive:true});let handle;
  try{handle=openSync(path,'wx');}catch(error){if(error.code!=='EEXIST')throw error;const previous=JSON.parse(readFileSync(path,'utf8'));let alive=true;try{process.kill(previous.pid,0);}catch(e){if(e.code==='ESRCH')alive=false;}if(alive)throw Error('更新正在进行');unlinkSync(path);handle=openSync(path,'wx');}
  writeFileSync(handle,JSON.stringify({pid:process.pid,nonce}));closeSync(handle);return nonce;
}
const readyPath = planPath => join(dirname(planPath), 'worker-ready.json');
const grantPath = planPath => join(dirname(planPath), 'worker-grant.json');
const HANDSHAKE_TIMEOUT_MS = 15000;
const psLiteral = value => "'" + value.replaceAll("'", "''") + "'";
const psEncoded = source => Buffer.from(source, 'utf16le').toString('base64');

async function waitForWorkerFile(path, nonce, timeoutMs, accept, signal) {
  const deadline = Date.now() + timeoutMs;
  do {
    try {
      const value = JSON.parse(readFileSync(path, 'utf8'));
      if (value?.nonce === nonce && accept(value)) return value;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await delay(50, undefined, { signal });
  } while (Date.now() < deadline);
  throw Error('更新进程启动确认超时');
}

export async function launchWindowsUpdateWorker(script, planPath, home, {
  spawnProcess = spawn, execPath = process.execPath, env = process.env, timeoutMs = HANDSHAKE_TIMEOUT_MS
} = {}) {
  const paths = maintenancePaths(home);
  const { lockNonce } = JSON.parse(readFileSync(planPath, 'utf8'));
  const log = assertPinnedPath(paths, join(paths.data, 'update-worker.log'));
  const powershell = join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const runWorker = `
$ErrorActionPreference = 'Stop'
$log = ${psLiteral(log)}
try {
  $broker = Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
  $parent = Get-Process -Id $broker.ParentProcessId
  $desktopExplorer = Join-Path $env:SystemRoot 'explorer.exe'
  if ($parent.Path -ne $desktopExplorer -or $parent.SessionId -ne (Get-Process -Id $PID).SessionId) {
    throw 'Windows update broker was not created by desktop Explorer'
  }
  Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue
  $env:ELECTRON_RUN_AS_NODE = '1'
  $env:NODE_USE_ENV_PROXY = '0'
  $script = ${psLiteral(script)}
  $plan = ${psLiteral(planPath)}
  $exe = ${psLiteral(execPath)}
  $workerArgs = '"{0}" "{1}"' -f $script, $plan
  $worker = Start-Process -FilePath $exe -ArgumentList $workerArgs -WindowStyle Hidden -WorkingDirectory ([System.IO.Path]::GetTempPath()) -RedirectStandardError $log -PassThru
  $worker.WaitForExit()
  if (Test-Path -LiteralPath $plan) {
    $recovery = Start-Process -FilePath $exe -ArgumentList ($workerArgs + ' --recover') -WindowStyle Hidden -WorkingDirectory ([System.IO.Path]::GetTempPath()) -PassThru
    $recovery.WaitForExit()
  }
} catch { Add-Content -LiteralPath $log -Value $_.Exception.Message }
`;
  // The worker inherits Explorer's jobs through the broker, outside the sidecar process tree.
  const shellArgs = '-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ' + psEncoded(runWorker);
  const delegate = `
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject Shell.Application
$desktop = $shell.Windows().FindWindowSW(0, 0, 8, [ref]0, 1)
if ($null -eq $desktop) { throw 'Explorer desktop shell unavailable' }
$desktop.Document.Application.ShellExecute(${psLiteral(powershell)}, ${psLiteral(shellArgs)}, '', 'open', 0)
`;
  const child = spawnProcess(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', psEncoded(delegate)], {
    cwd: tmpdir(), env, windowsHide: true, stdio: 'ignore'
  });
  let failed;
  const launchFailure = new Promise((_, reject) => { failed = reject; });
  child.once('error', failed);
  child.once('exit', code => { if (code !== 0) failed(Error('Explorer 无法启动更新进程')); });
  child.unref();
  const controller = new AbortController();
  try {
    const ready = await Promise.race([
      launchFailure,
      waitForWorkerFile(readyPath(planPath), lockNonce, timeoutMs, value => Number.isInteger(value.pid) && value.pid > 0, controller.signal)
    ]);
    return ready.pid;
  } finally { controller.abort(); }
}

export async function awaitUpdateWorkerGrant(plan, planPath, { timeoutMs = HANDSHAKE_TIMEOUT_MS * 2 } = {}) {
  const paths = maintenancePaths(plan.home);
  if (relative(plan.expectedRoot, paths.root) || relative(ownedJob(paths, plan.job), dirname(planPath))) throw Error('更新任务无效');
  const lock = updateLock(paths);
  const readLock = () => JSON.parse(readFileSync(lock, 'utf8'));
  if (!plan.lockNonce || readLock().nonce !== plan.lockNonce) throw Error('更新任务已失效');
  atomicJson(assertPinnedPath(paths, readyPath(planPath)), { nonce: plan.lockNonce, pid: process.pid });
  await waitForWorkerFile(assertPinnedPath(paths, grantPath(planPath)), plan.lockNonce, timeoutMs, value => value.pid === process.pid);
  const owner = readLock();
  if (owner.nonce !== plan.lockNonce || owner.pid !== process.pid) throw Error('更新任务已失效');
}

export function recoverUpdateJob(plan, planPath) {
  const paths = maintenancePaths(plan.home);
  const job = ownedJob(paths, plan.job);
  if (relative(plan.expectedRoot, paths.root) || relative(job, dirname(planPath))) throw Error('更新任务无效');
  const lock = JSON.parse(readFileSync(updateLock(paths), 'utf8'));
  if (lock.nonce !== plan.lockNonce || !isLockedWorkerDead(paths)) return;
  const recovered = recoverInterruptedInstall(paths);
  if (existsSync(assertPinnedPath(paths, join(paths.data, 'install-recovery.json')))) return;
  const previous = updateStatus(paths.home);
  if (!['completed', 'rolled-back', 'failed'].includes(previous.status) || recovered) {
    writeState(paths, { status: recovered ? 'rolled-back' : 'failed', version: plan.version, error: '更新进程异常退出' });
  }
  unlock(paths, plan.lockNonce);
  rmSync(assertPinnedPath(paths, job), { recursive: true, force: true });
}

function launchWorker(script,plan,home=homedir()){
  if (process.platform === 'win32') return launchWindowsUpdateWorker(script, plan, home);
  return new Promise((resolve,reject)=>{
    // The worker reads OS candidates itself. Only forward explicitly configured proxies.
    // Disable Node's env proxy handling at startup because it does not accept SOCKS URLs.
    const env={...process.env,ELECTRON_RUN_AS_NODE:'1',NODE_USE_ENV_PROXY:'0'};delete env.NODE_OPTIONS;
    const proxyUrl=resolveEffectiveProxyUrl({home,env});
    if(proxyUrl&&!env.HTTPS_PROXY&&!env.https_proxy){env.HTTPS_PROXY=proxyUrl;env.HTTP_PROXY=proxyUrl;}
    let logFd=null;
    try{
      const paths=maintenancePaths(home);
      mkdirSync(paths.data,{recursive:true});
      const logPath=assertPinnedPath(paths,join(paths.data,'update-worker.log'));
      logFd=openSync(logPath,'w',0o600);
    }catch{}
    const closeLog=()=>{if(logFd!==null){try{closeSync(logFd);}catch{}logFd=null;}};
    const child=spawn(process.execPath,[script,plan],{cwd:tmpdir(),env,windowsHide:true,detached:true,stdio:['ignore','ignore',logFd??'ignore']});
    child.once('error',err=>{closeLog();reject(err);});
    child.once('spawn',()=>{closeLog();child.unref();resolve(child.pid);});
  });
}
let preparing=false;
function ownedJob(paths,job){
  const jobs=assertPinnedPath(paths,join(paths.data,'jobs'));
  let target=resolve(job);
  const logicalRoot=installationPaths(paths.home).root;
  if(relative(paths.root,logicalRoot)){
    const relFromLogical=relative(logicalRoot,target);
    if(relFromLogical&&!relFromLogical.startsWith('..')&&!isAbsolute(relFromLogical)){
      target=join(paths.root,relFromLogical);
    }
  }
  return assertOwnedPath(jobs,target);
}
export async function startUpdate({currentVersion,expectedVersion,channel,home=homedir(),project=projectInfo(),fetcher}={}){
  const repoUrl=(project?.githubUrl||'https://github.com/taihaoqaq-bot/antigravity-forge-hub').replace(/\/+$/,'');
  let releaseUrl=`${repoUrl}/releases`;
  let latestVersion=expectedVersion||currentVersion||'';
  try{
    const release=await checkForUpdates({currentVersion,channel,project,home,fetcher});
    if(release?.releaseUrl)releaseUrl=release.releaseUrl;
    if(release?.version)latestVersion=release.version;
  }catch{}
  return {
    ok:false,
    status:'failed',
    manualOnly:true,
    manualRequired:true,
    code:'MANUAL_UPDATE_REQUIRED',
    version:latestVersion,
    releaseUrl,
    error:`AG Forge 已禁用插件内原地自动覆盖；请访问发布页 (${releaseUrl}) 或运行桌面 Antigravity汉化维护.bat [9] 确认后安全更新。`
  };
}

async function download(url,fetcher,maxSize){
  const value=new URL(url);if(value.protocol!=='https:'||value.hostname!=='github.com'||value.username||value.password)throw Error('更新下载地址无效');
  let lastError;
  for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await fetcher(url,{signal:AbortSignal.timeout(90000),timeoutMs:90000,redirect:'follow'});if(!response.ok)throw Error(`下载安装包失败 (HTTP ${response.status})`);
      if(response.url){const final=new URL(response.url);if(final.protocol!=='https:'||final.hostname!=='github.com'&&!final.hostname.endsWith('.githubusercontent.com'))throw Error('更新下载跳转地址无效');}
      const chunks=[];let size=0;
      for await(const chunk of response.body){size+=chunk.length;if(size>maxSize)throw Error('安装包超过大小限制');chunks.push(Buffer.from(chunk));}
      return Buffer.concat(chunks);
    }catch(error){
      lastError=error;
      if(attempt===0&&!/地址无效|超过大小限制|HTTP 4\d\d/.test(error?.message||'')){await new Promise(r=>setTimeout(r,800));continue;}
      throw error;
    }
  }
  throw lastError;
}
function verifyInstalledRuntime({paths,version}){
  const verifyRenderer=process.platform==='win32'?()=>verifyRendererReadiness(paths,version):undefined;
  return waitForRuntime(join(paths.data,'runtime'),version,{verifyRenderer});
}

export async function runUpdateJob(){
  const releaseUrl=`${projectInfo().githubUrl || 'https://github.com/taihaoqaq-bot/antigravity-forge-hub'}/releases`;
  throw Error(`AG Forge 已禁用插件内原地自动覆盖；请访问发布页 (${releaseUrl}) 或运行桌面 Antigravity汉化维护.bat [9] 安全更新。`);
}
