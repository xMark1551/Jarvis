' Double-click to start Jarvis with no console window.
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run "cmd /c node --env-file-if-exists=.env launch.js", 0, False
