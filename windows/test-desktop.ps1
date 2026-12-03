$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Use a disposable Windows runner for this desktop test.' }
Add-Type -AssemblyName System.Windows.Forms
$stage = Join-Path $env:RUNNER_TEMP 'Wangyuan preview with spaces'
New-Item -ItemType Directory -Force $stage | Out-Null
$app = $PSScriptRoot + '/..'
Copy-Item "$app/windows/native/Wangyuan.scr" $stage
Copy-Item "$app/src/桌面/lake.*" $stage
$form = New-Object Windows.Forms.Form
$form.ClientSize = New-Object Drawing.Size(320,180)
$form.Show()
$report = Join-Path $stage 'status'
$env:WANGYUAN_DESKTOP_TRACE = Join-Path $stage 'native-trace.txt'
$info = New-Object Diagnostics.ProcessStartInfo
$info.FileName = Join-Path $stage 'Wangyuan.scr'
$info.UseShellExecute = $false
$info.Arguments = "/p $($form.Handle.ToInt64()) `"$report`""
$child = [Diagnostics.Process]::Start($info)
try {
  $end = (Get-Date).AddSeconds(25)
  do {
    [Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 100
    if ($child.HasExited) { Get-Content -ErrorAction SilentlyContinue $env:WANGYUAN_DESKTOP_TRACE; throw "Preview exited with $($child.ExitCode): $(Get-Content -ErrorAction SilentlyContinue $report)" }
  } until ((Test-Path $report) -or (Get-Date) -ge $end)
  if (!(Test-Path $report) -or (Get-Content -Raw $report).Trim() -ne 'playing') { throw 'Screen saver preview did not play' }
  $form.Close()
  if (!$child.WaitForExit(5000) -or $child.ExitCode -ne 0) { throw 'Screen saver did not exit with preview parent' }
  Write-Host 'Confirmed native preview playback and exit when the preview parent is destroyed.'
} finally {
  if (!$child.HasExited) { $child.Kill() }
  $form.Dispose()
}

# Some hosted runners have no Explorer in the test session. In that case
# exercise both documented shell layouts with windows owned by this test.
Add-Type @'
using System;
using System.Runtime.InteropServices;
public sealed class TestShell : IDisposable {
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct WndClass { public uint style; public IntPtr proc; public int cbCls,cbWnd; public IntPtr instance,icon,cursor,brush; public string menu,name; }
    delegate IntPtr Procedure(IntPtr h,uint msg,IntPtr w,IntPtr l);
    static readonly Procedure callback=DefWindowProc;
    [DllImport("user32",CharSet=CharSet.Unicode)] static extern IntPtr DefWindowProc(IntPtr h,uint msg,IntPtr w,IntPtr l);
    [DllImport("user32",CharSet=CharSet.Unicode)] static extern ushort RegisterClass(ref WndClass cls);
    [DllImport("kernel32",CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string module);
    [DllImport("user32",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateWindowEx(int ex,string cls,string title,int style,int x,int y,int w,int h,IntPtr parent,IntPtr menu,IntPtr instance,IntPtr param);
    [DllImport("user32",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string name,string title);
    [DllImport("user32")] static extern bool DestroyWindow(IntPtr h);
    [DllImport("user32")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,int flags);
    [DllImport("user32")] static extern IntPtr GetWindow(IntPtr h,uint command);
    [DllImport("user32")] static extern IntPtr GetParent(IntPtr h);
    [DllImport("user32",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,System.Text.StringBuilder name,int max);
    delegate bool EnumWindow(IntPtr h,IntPtr data);
    [DllImport("user32")] static extern bool EnumWindows(EnumWindow callback,IntPtr data);
    [DllImport("user32")] static extern bool EnumChildWindows(IntPtr top,EnumWindow callback,IntPtr data);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    readonly IntPtr instance=GetModuleHandle(null);
    IntPtr shell,icons,worker;
    readonly bool raised;
    IntPtr Create(string name,IntPtr parent,int ex) {
        var cls=new WndClass {instance=instance,name=name,proc=Marshal.GetFunctionPointerForDelegate(callback)};
        RegisterClass(ref cls);
        var h=CreateWindowEx(ex,name,"Wangyuan isolated desktop",parent==IntPtr.Zero?unchecked((int)0x90000000):0x50000000,
            0,0,480,270,parent,IntPtr.Zero,instance,IntPtr.Zero);
        if(h==IntPtr.Zero)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        return h;
    }
    public TestShell(bool modern) {
        raised=modern;shell=Create("Progman",IntPtr.Zero,modern?0x00200000:0);
        worker=Create("WorkerW",modern?shell:IntPtr.Zero,0);icons=Create("SHELLDLL_DefView",shell,0);
        // On a classic desktop the background WorkerW immediately follows the
        // shell window in z-order. Other runner processes may have their own WorkerWs.
        SetWindowPos(worker,modern?new IntPtr(1):shell,0,0,480,270,0x10);
        // A normal opaque test window would cover the entire backplane. Leave
        // room for the compositor to present the video, as a real transparent icon layer does.
        if(modern)SetWindowPos(icons,IntPtr.Zero,0,0,32,32,0x14);
        else SetWindowPos(shell,IntPtr.Zero,540,12,96,64,0x14);
    }
    public bool ContainsWallpaper(int pid) {
        // Children must be below the icon layer, not independent top-level windows.
        for(var h=raised?GetWindow(icons,2):GetWindow(worker,5);h!=IntPtr.Zero;h=GetWindow(h,2)){
            uint owner;GetWindowThreadProcessId(h,out owner);if(owner==pid)return true;
        }
        return false;
    }
    public string Diagnose(int pid) {
        var lines=new System.Collections.Generic.List<string>();
        EnumWindow note=delegate(IntPtr h,IntPtr data){
            uint owner;GetWindowThreadProcessId(h,out owner);
            if(owner==pid){
                var name=new System.Text.StringBuilder(128);GetClassName(h,name,128);
                lines.Add(name+" "+h+" parent="+GetParent(h));
            }
            return true;
        };
        EnumWindows(delegate(IntPtr h,IntPtr p){note(h,p);EnumChildWindows(h,note,p);return true;},IntPtr.Zero);
        return "raised="+raised+" shell="+shell+" worker="+worker+" icons="+icons+" helper="+String.Join(" | ",lines);
    }
    public void Dispose(){if(worker!=IntPtr.Zero)DestroyWindow(worker);if(shell!=IntPtr.Zero)DestroyWindow(shell);}
}
'@
function Test-Wallpaper($fixture) {
    Remove-Item -ErrorAction SilentlyContinue $report
    $info.Arguments = "/wallpaper $PID `"$report`""
    $wall = [Diagnostics.Process]::Start($info)
    try {
        $end = (Get-Date).AddSeconds(25)
        while (!(Test-Path $report) -and !$wall.HasExited -and (Get-Date) -lt $end) {
            [Windows.Forms.Application]::DoEvents()
            Start-Sleep -Milliseconds 100
        }
        if (!(Test-Path $report) -or (Get-Content -Raw $report).Trim() -ne 'playing') {
            Get-Content -ErrorAction SilentlyContinue $env:WANGYUAN_DESKTOP_TRACE
            $diagnosis = if ($fixture) { $fixture.Diagnose($wall.Id) } else { "Explorer" }
            throw "Desktop host failed: $(Get-Content -ErrorAction SilentlyContinue $report) $diagnosis"
        }
        if ($fixture -and !$fixture.ContainsWallpaper($wall.Id)) { throw ('The movie did not attach below the icons: '+$fixture.Diagnose($wall.Id)) }
    } finally {
        if (!$wall.HasExited) { $wall.Kill(); $wall.WaitForExit(5000) | Out-Null }
    }
}
if ([TestShell]::FindWindow("Progman",$null) -eq [IntPtr]::Zero) {
    # A hosted session can provide Explorer without starting its shell at logon.
    Start-Process (Join-Path $env:SystemRoot 'explorer.exe')
    $shellDeadline = (Get-Date).AddSeconds(9)
    while ([TestShell]::FindWindow("Progman",$null) -eq [IntPtr]::Zero -and (Get-Date) -lt $shellDeadline) {
        Start-Sleep -Milliseconds 250
    }
}
if ([TestShell]::FindWindow("Progman",$null) -ne [IntPtr]::Zero) {
    Test-Wallpaper $null
    Write-Host 'Verified playing behind the Explorer desktop.'
} else {
    foreach ($raised in @($false,$true)) {
        Write-Host "Testing raised desktop = $raised"
        $fixture = [TestShell]::new($raised)
        try { Test-Wallpaper $fixture } finally { $fixture.Dispose() }
    }
    Write-Host 'Verified 4K wallpaper playback below icons in isolated classic and raised desktop layouts.'
}
