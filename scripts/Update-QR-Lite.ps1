# Update an existing unpacked QR Lite installation without changing its path.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$InstallDir,
    [Parameter(Mandatory = $true)][string]$ZipPath,
    [Parameter(Mandatory = $true)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$Sha256
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression

function Read-QRManifest([string]$Path) {
    $m = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($m.manifest_version -ne 3 -or $m.name -cne 'QR Lite · 二维码右键解析' -or
        $m.background.service_worker -cne 'worker.js' -or $m.version -notmatch '^\d+\.\d+\.\d+$' -or
        $m.PSObject.Properties['key'] -or $m.PSObject.Properties['update_url']) {
        throw "Not an unpacked QR Lite manifest (or it uses a store identity): $Path"
    }
    return $m
}

$root = Get-Item -LiteralPath $InstallDir
$zip = Get-Item -LiteralPath $ZipPath
if ($root -isnot [IO.DirectoryInfo] -or $null -eq $root.Parent -or
    ($root.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'InstallDir must name the existing QR Lite directory, not a drive root or link.'
}
# Do not touch anything installed or managed by the browser, even with a custom profile.
$managedProfile = '\\(?:Google\\Chrome(?: Beta| Dev| SxS)?|Microsoft\\Edge(?: Beta| Dev| SxS)?)\\User Data(?:\\|$)'
$managedVersion = '\\Extensions\\[a-p]{32}\\\d+(?:\.\d+){1,3}(?:_\d+)?(?:\\|$)'
if ($root.FullName -match $managedProfile -or $root.FullName -match $managedVersion) {
    throw 'Do not select a browser-managed profile or extension directory.'
}
for ($dir = $root.Parent; $null -ne $dir; $dir = $dir.Parent) {
    if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'The installation directory cannot be inside a redirected directory.'
    }
}
if (Test-Path -LiteralPath (Join-Path $root.FullName '_metadata')) {
    throw 'Do not select a browser-managed profile or extension directory.'
}
if ($zip -isnot [IO.FileInfo] -or $zip.Extension -ine '.zip') { throw 'ZipPath must name the official Actions ZIP.' }
if ($zip.FullName.StartsWith(($root.FullName + [IO.Path]::DirectorySeparatorChar), [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Keep the installer ZIP outside the existing extension directory.'
}
$installed = Read-QRManifest (Join-Path $root.FullName 'manifest.json')

# The manifest and every entry are flat relative to the archive root.
# Fail closed if the official layout changes; Windows CI exercises this list.
$files = @(
    'LICENSE', 'README.md', 'INSTALL.txt', 'manifest.json', 'worker.js',
    'decoder.js', 'caoliao.js', 'bubble.js', 'result.css', 'result.html', 'result.js',
    'icons/16.png', 'icons/32.png', 'icons/48.png', 'icons/128.png',
    'vendor/jsQR.js', 'vendor/jsQR.LICENSE', 'tests/qr-demo.html', 'tests/demo-qr.png'
)
$dirs = @('icons/', 'vendor/', 'tests/')
$nonce = [Guid]::NewGuid().ToString('N')
$stage = Join-Path $root.Parent.FullName ('.qr-lite-stage-' + $nonce)
$backup = Join-Path $root.Parent.FullName ($root.Name + '.backup-' + $nonce)
$stream = [IO.File]::Open($zip.FullName, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
try {
    if ($stream.Length -gt 16MB) { throw 'ZIP exceeds the size limit. Nothing was changed.' }
    $hasher = [Security.Cryptography.SHA256]::Create()
    try { $digest = [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-', '') }
    finally { $hasher.Dispose() }
    if ($digest -ine $Sha256) { throw 'ZIP differs from the Actions checksum. Nothing was changed.' }
    $stream.Position = 0
    $archive = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Read, $true)
    try {
        $seen = @{}
        foreach ($entry in $archive.Entries) {
            $name = $entry.FullName
            if ($seen.ContainsKey($name) -or
                (($files -cnotcontains $name) -and ($dirs -cnotcontains $name)) -or
                $entry.Length -gt 2MB) {
                throw "Unexpected ZIP entry: $name"
            }
            if (($dirs -ccontains $name) -and $entry.Length -ne 0) {
                throw "Invalid ZIP directory entry: $name"
            }
            $seen[$name] = $true
        }
        foreach ($file in $files) {
            if (-not $seen.ContainsKey($file)) { throw "Missing expected ZIP entry: $file" }
        }
        [void][IO.Directory]::CreateDirectory($stage)
        $buffer = New-Object byte[] 65536
        foreach ($file in $files) {
            $target = Join-Path $stage ($file.Replace([char]'/', [IO.Path]::DirectorySeparatorChar))
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
            $entry = $archive.GetEntry($file)
            $inputStream = $entry.Open()
            try {
                $out = [IO.File]::Open($target, [IO.FileMode]::CreateNew)
                try {
                    $bytes = 0L
                    while (($read = $inputStream.Read($buffer, 0, $buffer.Length)) -gt 0) {
                        $bytes += $read
                        if ($bytes -gt $entry.Length) { throw "Invalid expanded ZIP entry: $file" }
                        $out.Write($buffer, 0, $read)
                    }
                    if ($bytes -ne $entry.Length) { throw "Incomplete ZIP entry: $file" }
                } finally { $out.Dispose() }
            } finally { $inputStream.Dispose() }
        }
        $new = Read-QRManifest (Join-Path $stage 'manifest.json')
        if ($zip.Name -cne ('QR_Lite-' + $new.version + '.zip')) {
            throw 'ZIP filename and manifest version disagree.'
        }
        if ([version]$new.version -le [version]$installed.version) {
            throw "Version $($installed.version) is already installed or newer; nothing was changed."
        }
    } finally { $archive.Dispose() }

    # Commit only verified files; the original folder remains available as a backup.
    [IO.Directory]::Move($root.FullName, $backup)
    try {
        [IO.Directory]::Move($stage, $root.FullName)
    } catch {
        if (-not (Test-Path -LiteralPath $root.FullName)) {
            try { [IO.Directory]::Move($backup, $root.FullName) }
            catch { throw "Update and rollback failed. Restore '$backup' to '$($root.FullName)' before reloading." }
        } else { throw "Update could not finish. The original files are in '$backup'." }
        throw
    }
} finally {
    $stream.Dispose()
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}

Write-Output "QR Lite $($installed.version) -> $($new.version): $($root.FullName)"
Write-Output "Backup: $backup"
Write-Output 'Reload the existing QR Lite card. Do not click Load unpacked.'
