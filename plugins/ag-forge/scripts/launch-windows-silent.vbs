Option Explicit
' AG Forge zero-console Windows launcher wrapper (pure ASCII, Unicode-safe via COM BSTR).
' Works across any Windows user directory, custom AG_TOOLS_ROOT, or machines without global Node.js.
Dim fso, shell, scriptDir, launchScript, nodeExe, useElectronNode, cmd, i, arg, extraArgs
Dim appData, localAppData, progFiles, progFiles86, toolsRoot, nvmSymlink, userProfile
Dim candidates, idx, exeCandidates, fallbackExe, procEnv

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
launchScript = fso.BuildPath(scriptDir, "launch-windows.mjs")
appData = shell.ExpandEnvironmentStrings("%APPDATA%")
localAppData = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%")
progFiles = shell.ExpandEnvironmentStrings("%ProgramFiles%")
progFiles86 = shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
userProfile = shell.ExpandEnvironmentStrings("%USERPROFILE%")
toolsRoot = shell.ExpandEnvironmentStrings("%AG_TOOLS_ROOT%")
If toolsRoot = "%AG_TOOLS_ROOT%" Or Trim(toolsRoot) = "" Then toolsRoot = "C:\Tools"
nvmSymlink = shell.ExpandEnvironmentStrings("%NVM_SYMLINK%")
If nvmSymlink = "%NVM_SYMLINK%" Then nvmSymlink = ""

nodeExe = ""
useElectronNode = False
extraArgs = ""

If WScript.Arguments.Count >= 1 Then
  arg = Trim(WScript.Arguments(0))
  If LCase(Right(arg, 4)) = ".exe" And fso.FileExists(arg) Then
    nodeExe = arg
    i = 1
  Else
    i = 0
  End If
Else
  i = 0
End If

Do While i < WScript.Arguments.Count
  arg = WScript.Arguments(i)
  extraArgs = extraArgs & " """ & Replace(arg, """", """""") & """"
  i = i + 1
Loop

If nodeExe = "" Then
  candidates = Array( _
    fso.BuildPath(toolsRoot, "codegraph\current\node.exe"), _
    "C:\Tools\codegraph\current\node.exe", _
    fso.BuildPath(appData, "Antigravity\bin\agy-node.exe"), _
    fso.BuildPath(nvmSymlink, "node.exe"), _
    fso.BuildPath(progFiles, "nodejs\node.exe"), _
    fso.BuildPath(progFiles86, "nodejs\node.exe"), _
    fso.BuildPath(localAppData, "Programs\nodejs\node.exe"), _
    fso.BuildPath(userProfile, "scoop\shims\node.exe") _
  )
  For idx = 0 To UBound(candidates)
    If candidates(idx) <> "" And Left(candidates(idx), 1) <> "\" And fso.FileExists(candidates(idx)) Then
      nodeExe = candidates(idx)
      Exit For
    End If
  Next
End If

exeCandidates = Array( _
  fso.BuildPath(localAppData, "Programs\antigravity\Antigravity.exe"), _
  fso.BuildPath(localAppData, "Programs\Antigravity\Antigravity.exe"), _
  fso.BuildPath(progFiles, "Antigravity\Antigravity.exe"), _
  fso.BuildPath(progFiles, "antigravity\Antigravity.exe"), _
  fso.BuildPath(progFiles86, "Antigravity\Antigravity.exe") _
)
fallbackExe = ""
For idx = 0 To UBound(exeCandidates)
  If fso.FileExists(exeCandidates(idx)) Then
    fallbackExe = exeCandidates(idx)
    Exit For
  End If
Next

' Ultimate zero-dependency runtime fallback: use Antigravity.exe itself via ELECTRON_RUN_AS_NODE=1
If nodeExe = "" And fallbackExe <> "" Then
  nodeExe = fallbackExe
  useElectronNode = True
End If

If nodeExe <> "" And fso.FileExists(launchScript) Then
  Set procEnv = shell.Environment("PROCESS")
  If useElectronNode Then
    procEnv("ELECTRON_RUN_AS_NODE") = "1"
  Else
    procEnv.Remove "ELECTRON_RUN_AS_NODE"
  End If
  cmd = """" & nodeExe & """ """ & launchScript & """" & extraArgs
  shell.Run cmd, 0, False
  WScript.Quit 0
End If

' Last-resort direct launch so shortcut never fails even if plugin files were moved.
If fallbackExe <> "" Then
  shell.Run """" & fallbackExe & """ --remote-debugging-port=0" & extraArgs, 1, False
  WScript.Quit 0
End If

MsgBox "Antigravity.exe not found. Please reinstall Antigravity or restore the shortcut from AG Forge Settings.", vbExclamation, "AG Forge"
WScript.Quit 1
