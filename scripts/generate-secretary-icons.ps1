Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$sourcePath = Join-Path $root 'src\renderer\src\assets\secretary-portrait.png'
$iconPath = Join-Path $root 'resources\icon.png'
$buildIconPath = Join-Path $root 'build\icon.png'
$trayPath = Join-Path $root 'resources\tray.png'
$avatarPath = Join-Path $root 'src\renderer\src\assets\secretary-avatar.png'

if (-not (Test-Path $sourcePath)) {
  Write-Error "portrait not found: $sourcePath"
  exit 1
}

New-Item -ItemType Directory -Force -Path (Split-Path $iconPath), (Split-Path $trayPath) | Out-Null

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-Graphics([System.Drawing.Bitmap]$bitmap) {
  $g = [System.Drawing.Graphics]::FromImage($bitmap)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  return $g
}

$source = [System.Drawing.Image]::FromFile($sourcePath)

# --- Transparent avatar crop (ears + face) ---
$avatar = New-Object System.Drawing.Bitmap 256, 256
$g = New-Graphics $avatar
$g.Clear([System.Drawing.Color]::Transparent)
$srcRect = New-Object System.Drawing.Rectangle 250, 15, 600, 600
$dstRect = New-Object System.Drawing.Rectangle 0, 0, 256, 256
$g.DrawImage($source, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose()
$avatar.Save($avatarPath, [System.Drawing.Imaging.ImageFormat]::Png)
$avatar.Dispose()

# --- App icon: navy squircle with portrait and gold rim ---
$icon = New-Object System.Drawing.Bitmap 512, 512
$g = New-Graphics $icon
$g.Clear([System.Drawing.Color]::Transparent)
$clip = New-RoundedPath 8 8 496 496 112
$g.SetClip($clip)
$bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  (New-Object System.Drawing.Point 0, 0),
  (New-Object System.Drawing.Point 0, 512),
  [System.Drawing.Color]::FromArgb(255, 252, 246, 236),
  [System.Drawing.Color]::FromArgb(255, 240, 228, 210)
)
$g.FillRectangle($bgBrush, 0, 0, 512, 512)
$iconSrc = New-Object System.Drawing.Rectangle 235, 0, 620, 620
$iconDst = New-Object System.Drawing.Rectangle 0, 0, 512, 512
$g.DrawImage($source, $iconDst, $iconSrc, [System.Drawing.GraphicsUnit]::Pixel)
$fadeRect = New-Object System.Drawing.Rectangle 0, 290, 512, 222
$fadeBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  $fadeRect,
  [System.Drawing.Color]::FromArgb(0, 248, 239, 225),
  [System.Drawing.Color]::FromArgb(240, 248, 239, 225),
  90
)
$g.FillRectangle($fadeBrush, $fadeRect)
$g.ResetClip()
$glowPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(80, 185, 133, 92)), 10
$g.DrawPath($glowPen, $clip)
$goldPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(230, 185, 133, 92)), 3
$g.DrawPath($goldPen, $clip)
$tealPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(170, 90, 167, 176)), 1
$innerClip = New-RoundedPath 14 14 484 484 108
$g.DrawPath($tealPen, $innerClip)
$g.Dispose()
$icon.Save($iconPath, [System.Drawing.Imaging.ImageFormat]::Png)
Copy-Item $iconPath $buildIconPath -Force
$icon.Dispose()

# --- Tray icon: circular face with gold ring ---
$tray = New-Object System.Drawing.Bitmap 64, 64
$g = New-Graphics $tray
$g.Clear([System.Drawing.Color]::Transparent)
$circle = New-Object System.Drawing.Drawing2D.GraphicsPath
$circle.AddEllipse(2, 2, 60, 60)
$g.SetClip($circle)
$trayBg = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  (New-Object System.Drawing.Point 0, 0),
  (New-Object System.Drawing.Point 0, 64),
  [System.Drawing.Color]::FromArgb(255, 252, 246, 236),
  [System.Drawing.Color]::FromArgb(255, 240, 228, 210)
)
$g.FillRectangle($trayBg, 0, 0, 64, 64)
$traySrc = New-Object System.Drawing.Rectangle 290, 60, 560, 560
$trayDst = New-Object System.Drawing.Rectangle 0, 2, 64, 64
$g.DrawImage($source, $trayDst, $traySrc, [System.Drawing.GraphicsUnit]::Pixel)
$g.ResetClip()
$ringPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(230, 185, 133, 92)), 2
$g.DrawEllipse($ringPen, 2, 2, 60, 60)
$g.Dispose()
$tray.Save($trayPath, [System.Drawing.Imaging.ImageFormat]::Png)
$tray.Dispose()

$source.Dispose()
Write-Output 'secretary icons generated'
