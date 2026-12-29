$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$image = [Drawing.Image]::FromFile("$root\web\public\brand-logo-white-circle.png")
$icon = [IO.Path]::GetTempFileName()
try {
    $bitmap = [Drawing.Bitmap]::new($image, 256, 256)
    $png = [IO.MemoryStream]::new()
    $bitmap.Save($png, [Drawing.Imaging.ImageFormat]::Png)
    $writer = [IO.BinaryWriter]::new([IO.File]::Create($icon))
    try {
        # Single 256px PNG icon. Its image data follows the 22-byte ICO header.
        $writer.Write([byte[]](0,0,1,0,1,0,0,0,0,0,1,0,32,0))
        $writer.Write([int]$png.Length)
        $writer.Write([int]22)
        $writer.Write($png.ToArray())
    } finally {
        $writer.Dispose()
        $png.Dispose()
        $bitmap.Dispose()
    }
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 "/win32icon:$icon" "/out:$root\BinaryStudy.exe" "$PSScriptRoot\BinaryStudy.cs" "$PSScriptRoot\StartupWindow.cs"
    if ($LASTEXITCODE) { throw 'BinaryStudy launcher build failed.' }
} finally {
    $image.Dispose()
    Remove-Item -LiteralPath $icon
}
