# 安装与更新模型

进入本机 PartScope 的「模型包」管理页，选择「安装模型包」，打开一个 `.psmodel` 文件。核对品类、版本和来源。安装后在硬件图鉴中点击产品，检查部件、视图和装机信息。模型包本身是 ZIP 容器，可以单独分发。不要把整库的 ZIP 文件当成一个产品上传。

## 初次批量安装

从[模型发布页](https://github.com/PartScope/PartScope-Models/releases)下载需要的 .psmodel 文件放入同一目录，然后在程序仓库根目录执行命令。重复安装相同编号和版本会跳过。

```powershell
.\model.cmd install-all "D:\PartScope-Models"
.\model.cmd list
.\model.cmd verify
```

使用源码工程时将 `.\model.cmd` 换成 `npm run model --`。可以在命令末尾加 `--root D:\PS-Test\library` 选择独立模型库。批量安装逐包提交，安装期间部分成功的结果会保留，修复错误后可重跑。命令不会删除原模型。

## 升级装机台和散热器

本次包含 9 个品类。先更新应用再安装模型，保留原来的模型库和工单。使用全新 Windows 版时可解压到另一目录，两个实例使用不同的本机端口。自动分配的端口显示在启动窗口。请不要用新包里的示例库覆盖自己的库。

- FormD T1 Reference 1.0.3 与 MPG Z890I EDGE TI WIFI 1.0.1 提供机箱及主板安装位。NH-C14S 1.0.2 同时提供两种朝向和本组合的净距记录。
- 搭配 Core Ultra 5 225F、ValueRAM KVR56U46BS8-16 1.0.1 两条、990 PRO 裸板、GeForce RTX 5070 FE 和 SF1000。安装齐后打开散热器页上的「整机演示」，或在站点地址后加 `#build/demo/nh-c14s`。装机台会在当前页面试用方案。
- 另外两款电源为 FSP HYDRO Ti PRO 1000W 和长城猎金 K10MT 1050W。打开对应单品的「电源架构图」查看电路分区及证据。
- 清单中的反装、扩展卡、交流入口位置可通过装机链接和导出文件复核。变更机箱或主板版本时要按新版几何重新验证。软件会分别核对具体版本，缺少匹配记录时只显示已知条件和待核项目。

## 从原版升级处理器

在原工作区先保留模型库备份。新客户端随附处理器底面配准、独立芯粒特写和分解滑杆。如果只导入模型，请在已更新的客户端安装 `cpu-2.0.0`、`epyc-9996-1.0.0`、`xeon-698x-1.0.0` 和 `x14sra-t-e5b73e31f72c41-1.0.1`。第四个包更新试装用的保护盖与贴纸。原来的 `#cpu` 链接打开新版 9800X3D。原来保存了 698X 尺寸参考件的工作站方案会自动使用新模型。源码版处理器复核记录见 docs/processors.md。

## 只升级一个型号

下例假设已装 1.0.1，另有复核后的新版 1.1.0。安装时保留现有版本，验收后切换，需要时可以原路回退。管理界面的「切换版本」提供同一操作。

```powershell
.\model.cmd check "D:\Models\rocket-2230-1.1.0.psmodel"
.\model.cmd install "D:\Models\rocket-2230-1.1.0.psmodel" --stage
.\model.cmd switch rocket-2230 1.1.0
.\model.cmd switch rocket-2230 1.0.1
.\model.cmd history
```

停用使模型从图鉴和选件中消失。卸载会保留可恢复记录与文件，因此磁盘占用不会下降。已保存清单会保留原编号并给出缺件提示。重新启用或恢复后，再打开清单即可继续。

```powershell
.\model.cmd disable rocket-2230
.\model.cmd enable rocket-2230
.\model.cmd remove rocket-2230
.\model.cmd restore rocket-2230
.\model.cmd export rocket-2230 --out D:\Exports\rocket.psmodel
```

公开导出默认剔除私有文件。本机样品备份使用独立命令 `export 编号 --local --out 路径`，请单独保管。公开包不会包含原操作者工坊的私有历史。
