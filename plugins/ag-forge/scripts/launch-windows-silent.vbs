Option Explicit
' AG Forge zero-console Windows launcher wrapper (pure ASCII, Unicode-safe via COM BSTR).
Dim fso, shell, scriptDir, launchScript, nodeExe, cmd, i, arg, extraArgs, fallbackExe, appData, localAppData, candidates, idx

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
launchScript = fso.BuildPath(scriptDir, "launch-windows.mjs")
appData = shell.ExpandEnvironmentStrings("%APPDATA%")
localAppData = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%")

nodeExe = ""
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
    "C:\Tools\codegraph\current\node.exe", _
    fso.BuildPath(appData, "Antigravity\bin\agy-node.exe"), _
    shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe"), _
    shell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe") _
  )
  For idx = 0 To UBound(candidates)
    If fso.FileExists(candidates(idx)) Then
      nodeExe = candidates(idx)
      Exit For
    End If
  Next
End If

If nodeExe <> "" And fso.FileExists(launchScript) Then
  cmd = """" & nodeExe & """ """ & launchScript & """" & extraArgs
  shell.Run cmd, 0, False
  WScript.Quit 0
End If

' Fallback: launch Antigravity.exe directly so shortcut never fails even if plugin or node moved.
fallbackExe = fso.BuildPath(localAppData, "Programs\antigravity\Antigravity.exe")
If Not fso.FileExists(fallbackExe) Then
  fallbackExe = shell.ExpandEnvironmentStrings("%ProgramFiles%\Antigravity\Antigravity.exe")
End If
If fso.FileExists(fallbackExe) Then
  shell.Run """" & fallbackExe & """ --remote-debugging-port=0" & extraArgs, 1, False
  WScript.Quit 0
End If

MsgBox "Antigravity.exe not found. Please reinstall Antigravity or restore the shortcut from AG Forge Settings.", vbExclamation, "AG Forge"
WScript.Quit 1
