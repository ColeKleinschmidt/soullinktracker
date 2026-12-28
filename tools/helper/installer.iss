; The helper's installer (Inno Setup 6). tools/helper/build.py runs it after building the program's folder; do not run it by hand without the three /D values:
;
;   ISCC.exe /DAppVersion=0.1.0 /DSourceDir=<the built SoulLinkHelper folder> /DOutputDir=<where SoulLinkHelperSetup.exe goes> /DRoot=<the repository> installer.iss
;
; Installs for the current Windows user only (no administrator window, nothing outside the user's own folders), puts the program in
; %LOCALAPPDATA%\Programs\Soul Link Helper, adds a Start menu entry and an uninstaller, and, if the player leaves the box ticked, starts the helper with Windows
; (the same Run-key value the helper's own "Start with Windows" menu item writes, so the two agree).

#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#ifndef Root
  #define Root "..\.."
#endif

[Setup]
AppId={{6BBBCC5B-C079-4DD7-8F49-BA87EAA3298F}
AppName=Soul Link Helper
AppVersion={#AppVersion}
AppVerName=Soul Link Helper {#AppVersion}
AppPublisher=The Nuzlocke Tracker
AppPublisherURL=https://thenuzlocketracker.com
AppSupportURL=https://thenuzlocketracker.com
DefaultDirName={autopf}\Soul Link Helper
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=SoulLinkHelperSetup
SetupIconFile={#Root}\tools\helper\assets\soullink.ico
UninstallDisplayIcon={app}\SoulLinkHelper.exe
UninstallDisplayName=Soul Link Helper
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
; The helper holds this while it runs (tools/helper/windows.py MUTEX_NAME): setup asks for it to be closed before replacing or removing its files.
AppMutex=Local\SoulLinkTrackerHelper
CloseApplications=yes

[Tasks]
Name: "startup"; Description: "Start the helper when Windows starts"; GroupDescription: "Options:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\Soul Link Helper"; Filename: "{app}\SoulLinkHelper.exe"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "SoulLinkHelper"; ValueData: """{app}\SoulLinkHelper.exe"""; Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "{app}\SoulLinkHelper.exe"; Description: "Start the helper now"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; The pairing (the helper's saved token). Removing the program ends the pairing here; the site still lists it until it is removed in Settings.
Type: files; Name: "{userappdata}\SoulLinkTracker\helper.json"
Type: dirifempty; Name: "{userappdata}\SoulLinkTracker"
