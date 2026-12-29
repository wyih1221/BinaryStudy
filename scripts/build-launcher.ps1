$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot

function Build-Launcher($name, $logo, $iconName, $mode) {
    $image = [Drawing.Image]::FromFile("$root\web\public\$logo")
    $icon = [IO.Path]::GetTempFileName()
    try {
        $sizes = 16,20,24,32,40,48,64,96,128,256
        $writer = [IO.BinaryWriter]::new([IO.File]::Create($icon))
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
                    $graphics.DrawImage($image, 0, 0, $size, $size)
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
        Copy-Item -LiteralPath $icon -Destination "$PSScriptRoot\$iconName" -Force
        & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe "/define:$mode" /platform:x64 "/win32icon:$icon" "/out:$root\$name.exe" "$PSScriptRoot\BinaryStudy.cs"
        if ($LASTEXITCODE) { throw 'BinaryStudy launcher build failed.' }
    } finally {
        $image.Dispose()
        Remove-Item -LiteralPath $icon
    }
}

Build-Launcher 'BinaryStudy' 'brand-logo.png' 'BinaryStudy-transparent.ico' 'BROWSER_MODE'
Build-Launcher 'BinaryStudy-App' 'brand-logo.png' 'BinaryStudy-app.ico' 'APP_MODE'
