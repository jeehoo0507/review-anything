# Review Anything 윈도우 설치
#   새 보관함:    irm https://raw.githubusercontent.com/jeehoo0507/review-anything/main/install.ps1 | iex
#   쓰던 보관함:  & ([scriptblock]::Create((irm https://raw.githubusercontent.com/jeehoo0507/review-anything/main/install.ps1))) -Vault "보관함 경로"
param([string]$Vault, [string]$Ref = 'main')

& {
  param([string]$Vault, [string]$Ref)
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $repo = 'jeehoo0507/review-anything'
  $plugin = '.obsidian/plugins/review-anything'
  $files = 'main.js', 'manifest.json', 'styles.css'
  $utf8 = New-Object Text.UTF8Encoding $false
  $temp = Join-Path ([IO.Path]::GetTempPath()) ('review-anything-' + [guid]::NewGuid().ToString('N'))

  function Say($text) { Write-Host $text -ForegroundColor Yellow }
  function Get-Web($url, $to) { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $to }
  function Find-Obsidian {
    "$env:LOCALAPPDATA\Programs\Obsidian\Obsidian.exe", "$env:LOCALAPPDATA\Obsidian\Obsidian.exe", "$env:ProgramFiles\Obsidian\Obsidian.exe" |
      Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  }

  # 받은 파일이 release.json 에 적힌 것과 같은지
  function Test-Files($dir, $release) {
    foreach ($f in $files) {
      if ((Get-FileHash -LiteralPath (Join-Path $dir $f) -Algorithm SHA256).Hash -ne $release.files.$f) { throw "파일이 깨졌어요: $f. 다시 실행해 주세요" }
    }
  }

  # 쓰던 보관함: 플러그인 파일만 넣고 켬. 노트와 설정은 그대로
  function Add-Plugin($vault, $raw, $release) {
    foreach ($f in $files) { Get-Web "$raw/$plugin/$f" (Join-Path $temp $f) }
    Test-Files $temp $release
    $to = Join-Path $vault $plugin
    New-Item -ItemType Directory -Force -Path $to | Out-Null
    foreach ($f in $files) { Copy-Item -LiteralPath (Join-Path $temp $f) -Destination (Join-Path $to $f) -Force }
    $list = Join-Path $vault '.obsidian/community-plugins.json'
    $on = @()
    if (Test-Path -LiteralPath $list) { $on = @([IO.File]::ReadAllText($list, $utf8) | ConvertFrom-Json | ForEach-Object { $_ }) }
    if ($on -notcontains 'review-anything') {
      $on = @($on) + 'review-anything'
      [IO.File]::WriteAllText($list, (ConvertTo-Json -InputObject $on), $utf8)
    }
  }

  # 새 보관함: 폴더와 양식까지 전부
  function New-Vault($vault, $sha, $release) {
    $zip = Join-Path $temp 'vault.zip'
    Get-Web "https://github.com/$repo/archive/$sha.zip" $zip
    Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $temp 'zip')
    $root = (Get-ChildItem -LiteralPath (Join-Path $temp 'zip') -Directory | Select-Object -First 1).FullName
    Test-Files (Join-Path $root $plugin) $release
    New-Item -ItemType Directory -Force -Path $vault | Out-Null
    Get-ChildItem -LiteralPath $root -Force | Copy-Item -Destination $vault -Recurse -Force
  }

  # 카카오 큰글씨: 지금 사용자에게만 설치 (관리자 권한이 필요 없음)
  function Add-Fonts {
    $dir = "$env:LOCALAPPDATA\Microsoft\Windows\Fonts"
    $key = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
    foreach ($w in 'Regular', 'Bold', 'ExtraBold') {
      $file = Join-Path $dir "KakaoBigSans-$w.ttf"
      if (-not (Test-Path -LiteralPath $file)) {
        $got = Join-Path $temp "$w.ttf"
        Get-Web "https://github.com/kakao/kakao-font/raw/main/Kakao-Big-Sans/fonts/KakaoBigSans-$w.ttf" $got
        Copy-Item -LiteralPath $got -Destination $file
      }
      New-ItemProperty -Path $key -Name "Kakao Big Sans $w (TrueType)" -Value $file -PropertyType String -Force | Out-Null
    }
  }

  # 옵시디언의 보관함 목록에 넣어서 켜자마자 열리게 함
  function Add-ToList($vault) {
    $file = "$env:APPDATA\obsidian\obsidian.json"
    $data = New-Object psobject
    if (Test-Path -LiteralPath $file) {
      $data = [IO.File]::ReadAllText($file, $utf8) | ConvertFrom-Json
      Copy-Item -LiteralPath $file -Destination "$file.bak" -Force
    }
    if (-not $data.vaults) { $data | Add-Member -NotePropertyName vaults -NotePropertyValue (New-Object psobject) -Force }
    $mine = $data.vaults.PSObject.Properties | Where-Object { $_.Value.path -eq $vault } | Select-Object -First 1
    if ($mine) { $mine.Value | Add-Member -NotePropertyName open -NotePropertyValue $true -Force }
    else {
      $entry = [pscustomobject]@{ path = $vault; ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); open = $true }
      $data.vaults | Add-Member -NotePropertyName ([guid]::NewGuid().ToString('N').Substring(0, 16)) -NotePropertyValue $entry
    }
    New-Item -ItemType Directory -Force -Path (Split-Path $file) | Out-Null
    [IO.File]::WriteAllText($file, (ConvertTo-Json -InputObject $data -Depth 20 -Compress), $utf8)
  }

  New-Item -ItemType Directory -Path $temp | Out-Null
  try {
    $old = [bool]$Vault
    if ($old) {
      if (-not (Test-Path -LiteralPath (Join-Path $Vault '.obsidian'))) { throw "보관함이 아니에요: $Vault" }
      $Vault = (Resolve-Path -LiteralPath $Vault).ProviderPath
    } else {
      $Vault = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Review Anything'
      $old = Test-Path -LiteralPath (Join-Path $Vault '.obsidian')
      if (-not $old -and (Get-ChildItem -LiteralPath $Vault -Force -ErrorAction SilentlyContinue)) { throw "이미 다른 파일이 있는 폴더예요: $Vault" }
    }

    Say '1/4 플러그인 받는 중'
    $sha = (Invoke-RestMethod -UseBasicParsing "https://api.github.com/repos/$repo/commits/$Ref").sha
    $raw = "https://raw.githubusercontent.com/$repo/$sha"
    $release = Invoke-RestMethod -UseBasicParsing "$raw/release.json"
    if ($old) { Add-Plugin $Vault $raw $release } else { New-Vault $Vault $sha $release }

    Say '2/4 글꼴 설치 중'
    try { Add-Fonts } catch { Write-Warning "글꼴은 설치하지 못했어요: $($_.Exception.Message)" }

    Say '3/4 옵시디언 확인 중'
    $app = Find-Obsidian
    if (-not $app -and (Get-Command winget -ErrorAction SilentlyContinue)) {
      winget install --exact --id Obsidian.Obsidian --source winget --scope user | Out-Host
      $app = Find-Obsidian
    }

    Say '4/4 보관함 여는 중'
    if (-not $app) {
      Write-Warning "옵시디언을 설치하지 못했어요. https://obsidian.md/download 에서 설치한 뒤 이 폴더를 보관함으로 열어 주세요: $Vault"
    } elseif (Get-Process Obsidian -ErrorAction SilentlyContinue) {
      if ($old) { Say '옵시디언을 껐다 켜면 적용돼요' }
      else { Say "옵시디언이 켜져 있어요. 보관함 폴더 열기에서 이 폴더를 골라 주세요: $Vault" }
    } else {
      Add-ToList $Vault
      Start-Process -FilePath $app
      if ($old) { Say '안 보이면 설정 → 커뮤니티 플러그인에서 Review Anything을 켜 주세요' }
      else { Say '옵시디언에서 "작성자를 신뢰하고 플러그인 사용하기"를 눌러 주세요' }
    }
    Say "끝났어요. 보관함: $Vault"
  } finally {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
  }
} $Vault $Ref
