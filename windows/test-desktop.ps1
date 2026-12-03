$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$stage = Join-Path $env:RUNNER_TEMP 'Wangyuan preview with spaces'
New-Item -ItemType Directory -Force $stage | Out-Null
$app = 'portable/Wangyuan/resources/app'
Copy-Item "$app/windows/native/Wangyuan.scr" $stage
Copy-Item "$app/src/桌面/lake.*" $stage
$form = New-Object Windows.Forms.Form
$form.ClientSize = New-Object Drawing.Size(320,180)
$form.Show()
$report = Join-Path $stage 'status'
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
    if ($child.HasExited) { throw "Preview exited with $($child.ExitCode): $(Get-Content -ErrorAction SilentlyContinue $report)" }
  } until ((Test-Path $report) -or (Get-Date) -ge $end)
  if (!(Test-Path $report) -or (Get-Content -Raw $report).Trim() -ne 'playing') { throw 'Screen saver preview did not play' }
  $form.Close()
  if (!$child.WaitForExit(5000) -or $child.ExitCode -ne 0) { throw 'Screen saver did not exit with preview parent' }
  Write-Host 'Confirmed native preview playback and exit when the preview parent is destroyed.'
} finally {
  if (!$child.HasExited) { $child.Kill() }
  $form.Dispose()
}

# Also exercise the wallpaper path on the disposable runner if an Explorer shell
# is present. The process only owns its child surfaces; closing it restores the desktop.
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class TestShell {
    [DllImport("user32",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string name,string title);
}
'@
if ([TestShell]::FindWindow("Progman",$null) -ne [IntPtr]::Zero) {
    Remove-Item -ErrorAction SilentlyContinue $report
    $info.Arguments = "/wallpaper $PID `"$report`""
    $wall = [Diagnostics.Process]::Start($info)
    try {
        $end = (Get-Date).AddSeconds(25)
        while (!(Test-Path $report) -and !$wall.HasExited -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 150 }
        if (!(Test-Path $report) -or (Get-Content -Raw $report).Trim() -ne 'playing') {
            throw "Desktop host failed: $(Get-Content -ErrorAction SilentlyContinue $report)"
        }
        Write-Host 'Verified playing behind the Explorer desktop.'
    } finally {
        if (!$wall.HasExited) { $wall.Kill(); $wall.WaitForExit(5000) | Out-Null }
    }
} else { Write-Host 'No Explorer desktop in this runner session; system preview was tested.' }
