$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing,System.Web.Extensions -Path (Join-Path $PSScriptRoot '../src/windows-taskbar-host.cs')
$quotaTestOutput = Join-Path $PSScriptRoot '../tmp/taskbar'
[IO.Directory]::CreateDirectory($quotaTestOutput) | Out-Null
$quotaTestParent = New-Object Windows.Forms.Form
$quotaTestParent.ClientSize = New-Object Drawing.Size(1200,40)
$quotaTestWidget = New-Object QuotaTaskbar($quotaTestParent.Handle)
$quotaTestParent.Controls.Add($quotaTestWidget)
try {
  $quotaTestRows = New-Object 'Collections.Generic.List[QuotaTaskbar+Row]'
  foreach ($quotaTestGroup in 1..4) {
    foreach ($quotaTestWindow in 1..$quotaTestGroup) {
      $quotaTestRow = New-Object QuotaTaskbar+Row
      $quotaTestRow.providerId = "vendor$quotaTestGroup"
      $quotaTestRow.period = "window$quotaTestWindow"
      $quotaTestRow.label = "厂商$quotaTestGroup 周期$quotaTestWindow"
      $quotaTestRow.windowLabel = "W$quotaTestWindow"
      $quotaTestRow.iconKind = if ($quotaTestGroup -eq 2) { 'star' } else { 'letter' }
      $quotaTestRow.iconText = 'Q'
      $quotaTestRow.remainingPercent = 60
      $quotaTestRow.timePercent = 35
      $quotaTestRow.countdown = '4h 0m'
      if ($quotaTestGroup -eq 2) { $quotaTestRow.loading = $true }
      if ($quotaTestGroup -eq 3) { $quotaTestRow.parseError = $true }
      if ($quotaTestGroup -eq 4) { $quotaTestRow.remainingPercent = $null }
      $quotaTestRows.Add($quotaTestRow)
    }
  }
  $quotaTestState = New-Object QuotaTaskbar+State
  $quotaTestState.rows = $quotaTestRows.ToArray()
  $quotaTestWidget.UpdateState($quotaTestState)
  foreach ($quotaTestScale in @(1,1.5,2)) {
    $quotaTestWidget.RenderScale = $quotaTestScale
    foreach ($quotaTestLight in @($false,$true)) {
      $quotaTestWidget.LightTheme = $quotaTestLight
      foreach ($quotaTestWidth in @(944,804,128)) {
        $quotaTestBitmap = $quotaTestWidget.RenderSurface([int]($quotaTestWidth*$quotaTestScale),[int](40*$quotaTestScale))
        try {
          if ($quotaTestBitmap.Width -ne [int]($quotaTestWidth*$quotaTestScale)) { throw 'Unexpected render size' }
          $quotaTestBitmap.Save((Join-Path $quotaTestOutput "dynamic-$quotaTestWidth-$quotaTestScale-$quotaTestLight.png"),[Drawing.Imaging.ImageFormat]::Png)
        } finally { $quotaTestBitmap.Dispose() }
      }
    }
  }
  $quotaTestRect = New-Object Drawing.RectangleF(0,0,24,24)
  $quotaTestPath = [QuotaTaskbar]::QuotaPath($quotaTestRect,5)
  try {
    $quotaTestFull = [QuotaTaskbar]::RemainingPoints($quotaTestPath,100)
    $quotaTestHalf = [QuotaTaskbar]::RemainingPoints($quotaTestPath,50)
    if ($quotaTestHalf.Length -ge $quotaTestFull.Length) { throw 'Consumed gap did not grow' }
    $quotaTestEmpty = [QuotaTaskbar]::RemainingPoints($quotaTestPath,0)
    if ($quotaTestEmpty.Length -ne 1) { throw 'Empty quota must have no foreground' }
  } finally { $quotaTestPath.Dispose() }
  Write-Output 'PASS: native C# compiled; 4 providers / 10 arbitrary windows; 18 renders; DPI 100/150/200%; dark/light; normal/compact/collapsed; quota path.'
} finally { $quotaTestWidget.Dispose(); $quotaTestParent.Dispose() }
