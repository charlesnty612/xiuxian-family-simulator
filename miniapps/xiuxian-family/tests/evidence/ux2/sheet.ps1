param(
  [string]$Dir = "D:\VibeCoding\MiniApp\修仙家族模拟器\UI-UX二轮诊断截图",
  [string]$Prefix = "竖-",
  [int]$Start = 12,
  [int]$End = 38,
  [int]$Cols = 3,
  [int]$Rows = 3,
  [int]$ThumbW = 320,
  [int]$ThumbH = 640
)
Add-Type -AssemblyName System.Drawing
$files = Get-ChildItem -LiteralPath $Dir -Filter "$Prefix*.png" | Where-Object { $_.BaseName -match "^$([regex]::Escape($Prefix))(\d+)-" } | Where-Object { [int]$Matches[1] -ge $Start -and [int]$Matches[1] -le $End } | Sort-Object BaseName
$per = $Cols * $Rows
$sheet = 0
for ($i = 0; $i -lt $files.Count; $i += $per) {
  $sheet++
  $chunk = $files[$i..([Math]::Min($i + $per - 1, $files.Count - 1))]
  $bmp = New-Object System.Drawing.Bitmap ($Cols * $ThumbW), ($Rows * ($ThumbH + 28))
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::FromArgb(30, 30, 30))
  $font = New-Object System.Drawing.Font("Microsoft YaHei", 14, [System.Drawing.FontStyle]::Bold)
  $brush = [System.Drawing.Brushes]::White
  for ($j = 0; $j -lt $chunk.Count; $j++) {
    $col = $j % $Cols
    $row = [Math]::Floor($j / $Cols)
    $x = $col * $ThumbW
    $y = $row * ($ThumbH + 28)
    $img = [System.Drawing.Image]::FromFile($chunk[$j].FullName)
    $g.DrawImage($img, $x, $y + 28, $ThumbW, $ThumbH)
    $g.DrawString($chunk[$j].BaseName, $font, $brush, ($x + 6), ($y + 4))
    $img.Dispose()
  }
  $out = Join-Path $Dir ("_sheet-" + $Prefix.TrimEnd('-') + "-" + $sheet + ".png")
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Output $out
}
