Option Explicit
Dim shell, root, browser, command
Set shell = CreateObject("WScript.Shell")
root = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
browser = WScript.Arguments(0)
If browser <> "Chrome" And browser <> "Edge" Then WScript.Quit 1
command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & root & "\desktop.ps1"" -Browser " & browser
shell.Run command, 0, False
