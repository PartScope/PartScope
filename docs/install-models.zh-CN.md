# 安装与更新模型

[English](install-models.md) · **简体中文**

进入本机 PartScope 的「模型包」管理页，选择「安装模型包」，打开一个 `.psmodel` 文件。核对品类、版本和来源。安装后在硬件图鉴中点击产品，检查部件、视图和装机信息。模型包本身是 ZIP 容器，可以单独分发。不要把整库的 ZIP 文件当成一个产品上传。

## 初次批量安装

从[模型发布页](https://github.com/PartScope/PartScope-Models/releases)下载需要的 .psmodel 文件放入同一目录，然后在程序仓库根目录执行命令。重复安装相同编号和版本会跳过。

```powershell
.\model.cmd install-all "D:\PartScope-Models"
.\model.cmd list
.\model.cmd verify
```

使用源码工程时将 `.\model.cmd` 换成 `npm run model --`。可以在命令末尾加 `--root D:\PS-Test\library` 选择独立模型库。批量安装逐包提交，安装期间部分成功的结果会保留，修复错误后可重跑。命令不会删除原模型。

## 试装与升级

先备份原来的模型库和工单。使用同一批[公开模型包](https://github.com/PartScope/PartScope-Models/releases/latest)进行试装，可在对应版本的 `SHA256SUMS` 中核对准确文件名和摘要。在 Windows PowerShell 中可用 `Get-FileHash -Algorithm SHA256 <文件路径>` 检查下载结果。完整型号、版本和来源可通过[模型目录](https://partscope-models.madtom.us/)查看。

例如试装 NH-C14S 时，可导入 FormD T1 Reference、MPG Z890I EDGE TI WIFI、Core Ultra 5 225F、ValueRAM KVR56U46BS8-16、990 PRO 裸板、GeForce RTX 5070 FE、SF1000 和 NH-C14S。在散热器页打开「整机演示」，或访问 [NH-C14S 在线试装](https://partscope.madtom.us/#build/demo/nh-c14s)。切换方向后检查净距与交流入口。变更机箱或主板版本后，应核对新版几何。缺少对应测量记录时，软件只显示已知条件和待核项目。

CPU 背面、开盖与芯粒特写的检查方法见[处理器复核](processors.zh-CN.md)。公开包只包含可分发的内容，部分图像或查看模式取决于型号和来源授权。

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
