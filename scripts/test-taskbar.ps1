$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing,System.Web.Extensions -Path (Join-Path $PSScriptRoot '../src/windows-taskbar-host.cs')
$quotaTestOutput = Join-Path $PSScriptRoot '../tmp/taskbar'
[IO.Directory]::CreateDirectory($quotaTestOutput) | Out-Null
$quotaTestParent = New-Object Windows.Forms.Form
$quotaTestParent.ClientSize = New-Object Drawing.Size(1200,40)
$quotaTestWidget = New-Object QuotaTaskbar($quotaTestParent.Handle)
$quotaTestParent.Controls.Add($quotaTestWidget)
$quotaTaskbarHandle = $quotaTestWidget.Handle
$quotaFloatWidget = New-Object QuotaTaskbar([IntPtr]::Zero,$true)
$quotaFloatWidget.SuppressShowing = $true
$quotaFloatHandle = $quotaFloatWidget.Handle
$quotaSavedWriter = [Console]::Out
$quotaCapturedWriter = New-Object IO.StringWriter
[Console]::SetOut($quotaCapturedWriter)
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
  $quotaTestStrings = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../src/i18n/locales/ui.zh-CN.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $quotaTestState.strings.appName = $quotaTestStrings.'app.name'
  $quotaTestState.strings.title = $quotaTestStrings.'taskbar.title'
  $quotaTestState.strings.hint = $quotaTestStrings.'taskbar.hint'
  $quotaTestState.strings.remaining = $quotaTestStrings.'taskbar.remaining'
  $quotaTestState.strings.unavailable = $quotaTestStrings.'taskbar.unavailable'
  $quotaTestState.strings.loading = $quotaTestStrings.'taskbar.loading'
  $quotaTestState.rows = $quotaTestRows.ToArray()
  foreach ($quotaLocale in @('en','ko','zh-CN')) {
    $quotaLocalized = Get-Content -LiteralPath (Join-Path $PSScriptRoot "../src/i18n/locales/ui.$quotaLocale.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    $quotaTestState.strings.appName = $quotaLocalized.'app.name'
    $quotaTestState.strings.title = $quotaLocalized.'taskbar.title'
    $quotaTestState.strings.hint = $quotaLocalized.'taskbar.hint'
    $quotaTestState.strings.remaining = $quotaLocalized.'taskbar.remaining'
    $quotaTestState.strings.unavailable = $quotaLocalized.'taskbar.unavailable'
    $quotaTestState.strings.loading = $quotaLocalized.'taskbar.loading'
    $quotaTestWidget.UpdateState($quotaTestState)
    if ($quotaTestWidget.Text -ne $quotaLocalized.'taskbar.title') { throw "Wrong title for $quotaLocale" }
    foreach ($quotaText in @('taskbar.hint','taskbar.loading','taskbar.unavailable')) {
      if (-not $quotaTestWidget.AccessibleName.Contains($quotaLocalized.$quotaText)) { throw "Missing native translation: $quotaLocale/$quotaText" }
    }
  }
  $quotaRenderCount = 0
  foreach ($quotaMode in @('full','compact','floating')) {
    $quotaTestState.mode = $quotaMode
    $quotaSurface = if ($quotaMode -eq 'floating') { $quotaFloatWidget } else { $quotaTestWidget }
    $quotaSurface.UpdateState($quotaTestState)
    if ($quotaSurface.Text -ne $quotaTestStrings.'taskbar.title') { throw 'Native window did not use the localized title' }
    if (-not $quotaSurface.AccessibleName.Contains($quotaTestStrings.'taskbar.hint')) { throw 'Native accessibility hint did not use localization resources' }
    if (-not $quotaSurface.AccessibleName.Contains($quotaTestStrings.'taskbar.loading')) { throw 'Native loading hint did not use localization resources' }
    if (-not $quotaSurface.AccessibleName.Contains($quotaTestStrings.'taskbar.unavailable')) { throw 'Native unavailable hint did not use localization resources' }
    if ($quotaMode -eq 'compact' -and $quotaSurface.CurrentLayout -ne 'compact') { throw 'Compact surface did not select compact layout' }
    if ($quotaMode -eq 'full' -and $quotaSurface.CurrentLayout -ne 'full') { throw 'Full surface did not select full layout' }
  foreach ($quotaTestScale in @(1,1.25,1.5,1.75,2)) {
    $quotaSurface.RenderScale = $quotaTestScale
    foreach ($quotaTestLight in @($false,$true)) {
      $quotaSurface.LightTheme = $quotaTestLight
        $quotaTestWidth = $quotaSurface.LogicalWidth($quotaMode -eq 'compact')
        $quotaTestBitmap = $quotaSurface.RenderSurface([int]($quotaTestWidth*$quotaTestScale),[int](40*$quotaTestScale))
        try {
          if ($quotaTestBitmap.Width -ne [int]($quotaTestWidth*$quotaTestScale)) { throw 'Unexpected render size' }
          $quotaTestBitmap.Save((Join-Path $quotaTestOutput "dynamic-$quotaMode-$quotaTestScale-$quotaTestLight.png"),[Drawing.Imaging.ImageFormat]::Png)
          $quotaRenderCount++
        } finally { $quotaTestBitmap.Dispose() }
    }
  }
  }
  if ([QuotaTaskbar]::SelectLayout('auto',588,1176) -ne 'full') { throw 'Half-width equality must remain full' }
  if ([QuotaTaskbar]::SelectLayout('auto',588,1175) -ne 'compact') { throw 'Half-width boundary did not select compact' }
  if ([QuotaTaskbar]::SelectLayout('full',588,700) -ne 'full') { throw 'Manual full was overridden' }
  if ([QuotaTaskbar]::SelectLayout('compact',588,3000) -ne 'compact') { throw 'Manual compact was overridden' }
  if ([QuotaTaskbar]::SelectLayout('floating',588,100) -ne 'full') { throw 'Floating must stay full' }
  foreach ($quotaBudget in @(100,500,1175,1176,3000)) { if ([QuotaTaskbar]::SelectLayout('auto',588,$quotaBudget) -eq 'floating') { throw 'Auto entered floating' } }
  $quotaAutoState = New-Object QuotaTaskbar+State
  $quotaAutoState.rows = @($quotaTestRows[1],$quotaTestRows[2])
  $quotaAutoState.mode = 'auto'; $quotaTestWidget.RenderScale = 1
  $quotaTestParent.ClientSize = New-Object Drawing.Size(392,40)
  $quotaTestWidget.UpdateState($quotaAutoState)
  if ($quotaTestWidget.CurrentLayout -ne 'full') { throw 'Native positioning did not retain full at half-width equality' }
  $quotaTestParent.ClientSize = New-Object Drawing.Size(391,40)
  $quotaTestWidget.Position()
  if ($quotaTestWidget.CurrentLayout -ne 'compact') { throw 'Native positioning did not switch when half-width was exceeded' }
  $quotaClamp = [QuotaTaskbar]::ClampFloating((New-Object Drawing.Point(-500,1500)),(New-Object Drawing.Size(588,40)),(New-Object Drawing.Rectangle(0,0,1000,700)))
  if ($quotaClamp.X -ne 0 -or $quotaClamp.Y -ne 660) { throw 'Offscreen position was not clamped' }
  $quotaFloatState = New-Object QuotaTaskbar+State
  $quotaFloatState.mode = 'floating'; $quotaFloatState.rows = $quotaTestRows.ToArray()
  $quotaFloatState.floatingPosition = New-Object QuotaTaskbar+Placement
  $quotaFloatState.floatingPosition.x = 100; $quotaFloatState.floatingPosition.y = 100
  $quotaFloatWidget.UpdateState($quotaFloatState)
  $quotaBeforeDrag = $quotaFloatWidget.Size
  $quotaStartMessages = $quotaCapturedWriter.ToString().Length
  $quotaFloatWidget.PointerDown((New-Object Drawing.Point(100,100)))
  foreach ($quotaStep in 1..200) { $quotaFloatWidget.PointerMove((New-Object Drawing.Point((100+$quotaStep),(100+($quotaStep%20))))); if ($quotaFloatWidget.Size -ne $quotaBeforeDrag) { throw 'Floating drag changed size' } }
  $quotaFloatWidget.PointerUp([Windows.Forms.MouseButtons]::Left,(New-Object Drawing.Point(300,100)))
  $quotaDragMessages = $quotaCapturedWriter.ToString().Substring($quotaStartMessages)
  if ($quotaDragMessages -match '"type":"click"' -or $quotaDragMessages -notmatch '"type":"position"') { throw 'Drag must save position without querying' }
  $quotaDraggedPosition = $quotaFloatWidget.Location
  $quotaFloatWidget.UpdateState($quotaFloatState)
  if ($quotaFloatWidget.Location -ne $quotaDraggedPosition) { throw 'Quota update reset dragged position' }
  $quotaStartMessages = $quotaCapturedWriter.ToString().Length
  $quotaFloatWidget.PointerDown((New-Object Drawing.Point(100,100)))
  $quotaFloatWidget.PointerUp([Windows.Forms.MouseButtons]::Left,(New-Object Drawing.Point(100,100)))
  $quotaFloatWidget.PointerUp([Windows.Forms.MouseButtons]::Right,(New-Object Drawing.Point(100,100)))
  $quotaClickMessages = $quotaCapturedWriter.ToString().Substring($quotaStartMessages)
  if ($quotaClickMessages -notmatch '"type":"click"' -or $quotaClickMessages -notmatch '"type":"contextmenu"') { throw 'Floating click interactions missing' }
  $quotaFloatWidget.PointerDown((New-Object Drawing.Point(100,100)))
  $quotaFloatWidget.PointerMove((New-Object Drawing.Point(10000,10000)))
  $quotaFloatWidget.PointerUp([Windows.Forms.MouseButtons]::Left,(New-Object Drawing.Point(10000,10000)))
  $quotaArea = [Windows.Forms.Screen]::FromRectangle($quotaFloatWidget.Bounds).WorkingArea
  if (-not $quotaArea.Contains($quotaFloatWidget.Bounds)) { throw 'Drop outside displays did not restore visible bounds' }
  $quotaTestRect = New-Object Drawing.RectangleF(0,0,24,24)
  $quotaTestPath = [QuotaTaskbar]::QuotaPath($quotaTestRect,5)
  try {
    $quotaTestFull = [QuotaTaskbar]::RemainingPoints($quotaTestPath,100)
    $quotaTestHalf = [QuotaTaskbar]::RemainingPoints($quotaTestPath,50)
    if ($quotaTestHalf.Length -ge $quotaTestFull.Length) { throw 'Consumed gap did not grow' }
    $quotaTestEmpty = [QuotaTaskbar]::RemainingPoints($quotaTestPath,0)
    if ($quotaTestEmpty.Length -ne 1) { throw 'Empty quota must have no foreground' }
  } finally { $quotaTestPath.Dispose() }
  [Console]::SetOut($quotaSavedWriter)
  Write-Output "PASS: native C#; 4 providers / 10 windows; $quotaRenderCount renders; DPI 100/125/150/175/200%; dark/light; full/compact/floating; half-width boundary; 200 drag moves; no drag query; position preservation; clicks; quota path."
} finally { [Console]::SetOut($quotaSavedWriter); $quotaCapturedWriter.Dispose(); $quotaFloatWidget.Dispose(); $quotaTestWidget.Dispose(); $quotaTestParent.Dispose() }
