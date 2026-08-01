# Codex 工作区自动备份

脚本会每 30 分钟把整个 `D:\Codex桌面版\工作区` 增量备份到：

- `D:\Codex桌面版\工作区\_Codex-本地备份\workspace-mirror`：最新镜像
- `D:\Codex桌面版\工作区\_Codex-本地备份\daily-snapshots`：每日快照，保留 14 天

备份只写入本地 D 盘，不上传网络。依赖目录、缓存、截图、日志和常见凭据文件会自动排除。

手动运行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Backup-CodexWorkspace.ps1
```
