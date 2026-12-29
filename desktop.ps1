$ErrorActionPreference = 'Stop'
try {
    & "$PSScriptRoot\dev.ps1" -Desktop
} catch {
    Add-Type -AssemblyName System.Windows.Forms
    [Windows.Forms.MessageBox]::Show($_.Exception.Message, 'BinaryStudy') | Out-Null
    exit 1
}
