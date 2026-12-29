$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$image = [Drawing.Image]::FromFile("$root\web\public\brand-logo.png")
$icon = [IO.Path]::GetTempFileName()
function Write-LauncherIcon([string]$path, [switch]$Taskbar) {
    $sizes = 16,20,24,32,40,48,64,96,128,256
    $writer = [IO.BinaryWriter]::new([IO.File]::Create($path))
    try {
        # ICO directory entries precede the individual transparent PNG frames.
        $writer.Write([byte[]](0,0,1,0,$sizes.Count,0))
        $offset = 6 + 16 * $sizes.Count
        foreach ($size in $sizes) {
            $bitmap = [Drawing.Bitmap]::new($size, $size, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            $png = [IO.MemoryStream]::new()
            try {
                $graphics.Clear([Drawing.Color]::Transparent)
                $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::Half
                if ($Taskbar) {
                    # Fill more of the square vertically and thicken the narrow strokes.
                    $graphics.TranslateTransform([single]($size / 2), [single]($size / 2))
                    $graphics.ScaleTransform(1.04, 1.25)
                    foreach ($shift in -0.006, 0.006) {
                        $bounds = [Drawing.RectangleF]::new(($shift - 0.5) * $size, -0.5 * $size, $size, $size)
                        $graphics.DrawImage($image, $bounds)
                    }
                } else {
                    $graphics.DrawImage($image, 0, 0, $size, $size)
                }
                $bitmap.Save($png, [Drawing.Imaging.ImageFormat]::Png)
                $dimension = $size % 256
                $writer.Write([byte[]]($dimension,$dimension,0,0,1,0,32,0))
                $writer.Write([int]$png.Length)
                $writer.Write([int]$offset)
                $nextEntry = $writer.BaseStream.Position
                $writer.BaseStream.Position = $offset
                $writer.Write($png.ToArray())
                $offset += $png.Length
                $writer.BaseStream.Position = $nextEntry
            } finally {
                $png.Dispose()
                $graphics.Dispose()
                $bitmap.Dispose()
            }
        }
    } finally {
        $writer.Dispose()
    }
}

try {
    Write-LauncherIcon $icon
    Write-LauncherIcon "$PSScriptRoot\BinaryStudy-taskbar.ico" -Taskbar
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 "/win32icon:$icon" "/out:$root\BinaryStudy.exe" "$PSScriptRoot\BinaryStudy.cs" "$PSScriptRoot\StartupWindow.cs"
    if ($LASTEXITCODE) { throw 'BinaryStudy launcher build failed.' }
} finally {
    $image.Dispose()
    Remove-Item -LiteralPath $icon
}
