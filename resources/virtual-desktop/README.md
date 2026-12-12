# VirtualDesktop.exe

Vendored from [MScholtes/VirtualDesktop](https://github.com/MScholtes/VirtualDesktop)
v1.21 (MIT, Copyright (c) 2017 Markus Scholtes), file `VirtualDesktop11-24H2.cs`.
It is used by QxAI's "在新桌面执行" workflow option to create, switch, pin and
move windows between Windows 11 virtual desktops.

QxAI changes: `VirtualDesktop.cs` was converted to UTF-8 and a `/Watch` command
was added. It prints `CURRENT <index> <name>` every 300 ms so the app can pause
input the moment the user switches away from the automation desktop.

Rebuild on Windows (the .NET Framework 4 C# compiler ships with Windows):

```powershell
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" -nologo -target:exe -optimize+ -out:VirtualDesktop.exe VirtualDesktop.cs
```

The helper only talks to the Windows shell's undocumented virtual desktop COM
interfaces. It needs no installation, driver or administrator rights, and it
does not change anything until a flow with the option enabled actually runs.
