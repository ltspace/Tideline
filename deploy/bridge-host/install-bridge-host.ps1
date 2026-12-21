<#
.SYNOPSIS
    在 Windows 桥接主机上安装潮痕桥接服务（bridge_server + cloudflared tunnel）的开机自启。

.DESCRIPTION
    生成三个运行文件到 -InstallDir：
      - run-bridge.cmd   循环拉起 uvicorn 跑 backend/app/bridge_server.py（崩溃自动重启）
      - run-tunnel.cmd   循环拉起 cloudflared tunnel run tideline-bridge（崩溃自动重启）
      - tideline-bridge.vbs 放进当前用户 Startup 文件夹，登录后隐藏窗口异步启动上面两个 cmd

    重复运行本脚本是幂等的：会直接覆盖旧的三个文件。

.PARAMETER Token
    桥接鉴权密钥，写死进 run-bridge.cmd 的 TIDELINE_BRIDGE_TOKEN 环境变量。
    该文件落在用户 profile 下的 InstallDir，接受明文风险；若泄露，换新 token 重跑本脚本即可。

.PARAMETER RepoPath
    仓库根目录，默认根据本脚本所在路径（deploy/bridge-host/）反推。

.PARAMETER Port
    bridge_server 监听端口，默认 18080，需要和 cloudflared-config.yml 里的 service 端口一致。

.PARAMETER AgyBin
    可选：显式指定 agy.exe 路径，写进 run-bridge.cmd 的 TIDELINE_AGY_BIN。留空则由后端自动探测。

.PARAMETER ResponseModel
    可选：默认回应模型 slug，写进 run-bridge.cmd 的 TIDELINE_AGY_RESPONSE_MODEL。

.PARAMETER DigestModel
    可选：默认纪要模型 slug，写进 run-bridge.cmd 的 TIDELINE_AGY_DIGEST_MODEL。

.PARAMETER InstallDir
    生成文件的落地目录，默认 %LOCALAPPDATA%\tideline-bridge。
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$Token,

    [string]$RepoPath = (Resolve-Path "$PSScriptRoot\..\.."),

    [int]$Port = 18080,

    [string]$AgyBin = "",

    [string]$ResponseModel = "",

    [string]$DigestModel = "",

    [string]$InstallDir = "$env:LOCALAPPDATA\tideline-bridge"
)

$ErrorActionPreference = "Stop"

# 自动探测 uv.exe 完整路径，避免开机自启时 PATH 不完整导致找不到 uv
$uvCommand = Get-Command uv -ErrorAction SilentlyContinue
if (-not $uvCommand) {
    Write-Error "找不到 uv：请先安装 uv 并确保它在 PATH 中，再重新运行本脚本。"
    exit 1
}
$uvPath = $uvCommand.Source

if (-not (Test-Path $InstallDir)) {
    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
}

$backendPath = Join-Path $RepoPath "backend"

# 编码硬要求（真实踩过的坑）：
# 下面三个生成文件必须用 WriteAllText + [Text.Encoding]::ASCII 写出，换行显式拼 `r`n（CRLF）：
#   - .vbs 如果内容含 UTF-8 中文，Windows Script Host 解析会乱码/报错；
#   - .cmd 如果用 LF 换行（比如被 PowerShell 默认写出成 LF），`set` 在某些 cmd.exe 环境下会失效，
#     环境变量传不下去，bridge 起来后鉴权直接 401。
# 因此这三个文件的全部内容（含注释）必须是纯 ASCII，不能写中文——中文注释放在本 .ps1 脚本里就够了。

# --- run-bridge.cmd：循环运行 uvicorn，崩溃后 5 秒自动重启 ---
$runBridgeLines = @(
    "@echo off",
    "rem Runs the Tideline bridge server (backend/app/bridge_server.py) via uvicorn.",
    "rem Restarts automatically after a crash (see the loop below).",
    "set TIDELINE_BRIDGE_TOKEN=$Token"
)
if ($AgyBin) {
    $runBridgeLines += "set TIDELINE_AGY_BIN=$AgyBin"
}
if ($ResponseModel) {
    $runBridgeLines += "set TIDELINE_AGY_RESPONSE_MODEL=$ResponseModel"
}
if ($DigestModel) {
    $runBridgeLines += "set TIDELINE_AGY_DIGEST_MODEL=$DigestModel"
}
$runBridgeLines += @(
    ":loop",
    "`"$uvPath`" run --project `"$backendPath`" uvicorn --app-dir `"$backendPath`" app.bridge_server:app --host 127.0.0.1 --port $Port >> `"$InstallDir\bridge.log`" 2>&1",
    "timeout /t 5 /nobreak >nul",
    "goto loop"
)
$runBridgeContent = ($runBridgeLines -join "`r`n") + "`r`n"
$runBridgePath = Join-Path $InstallDir "run-bridge.cmd"
[IO.File]::WriteAllText($runBridgePath, $runBridgeContent, [Text.Encoding]::ASCII)

# --- run-tunnel.cmd：循环运行 cloudflared tunnel，崩溃后 5 秒自动重启 ---
$runTunnelLines = @(
    "@echo off",
    "rem Runs the cloudflared tunnel that exposes the bridge server as bridge.<domain>.",
    "rem Restarts automatically after a crash (see the loop below).",
    ":loop",
    "`"%LOCALAPPDATA%\cloudflared\cloudflared.exe`" tunnel run tideline-bridge >> `"$InstallDir\tunnel.log`" 2>&1",
    "timeout /t 5 /nobreak >nul",
    "goto loop"
)
$runTunnelContent = ($runTunnelLines -join "`r`n") + "`r`n"
$runTunnelPath = Join-Path $InstallDir "run-tunnel.cmd"
[IO.File]::WriteAllText($runTunnelPath, $runTunnelContent, [Text.Encoding]::ASCII)

# --- tideline-bridge.vbs：登录后隐藏窗口异步启动上面两个 cmd ---
$startupDir = [Environment]::GetFolderPath("Startup")
$vbsLines = @(
    "' Starts the Tideline bridge server and cloudflared tunnel at user logon.",
    "' Window style 0 = hidden, last argument False = do not wait (async).",
    'Set WShell = CreateObject("WScript.Shell")',
    ('WShell.Run """' + $runBridgePath + '""", 0, False'),
    ('WShell.Run """' + $runTunnelPath + '""", 0, False')
)
$vbsContent = ($vbsLines -join "`r`n") + "`r`n"
$vbsPath = Join-Path $startupDir "tideline-bridge.vbs"
[IO.File]::WriteAllText($vbsPath, $vbsContent, [Text.Encoding]::ASCII)

Write-Host "生成完毕："
Write-Host "  $runBridgePath"
Write-Host "  $runTunnelPath"
Write-Host "  $vbsPath  (Startup 文件夹，下次登录自动生效)"
Write-Host ""
Write-Host "立即生效：手动双击 run-bridge.cmd 和 run-tunnel.cmd 两个文件；"
Write-Host "或者直接注销重新登录，Startup 里的 vbs 会自动拉起两者。"
