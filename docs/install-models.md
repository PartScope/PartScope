# Install and update models

**English** · [简体中文](install-models.zh-CN.md)

Open **Packages** in the local PartScope app. Choose **Install model pack** and select one `.psmodel` file. Check the category, version and source, then inspect the part in the atlas and builder. Each package is a ZIP container for one product. Extract any outer archive before importing.

## Install several parts

Download the desired files from [model releases](https://github.com/PartScope/PartScope-Models/releases) to one directory. Run these commands at the application root. The installer skips versions already present.

```powershell
.\model.cmd install-all "D:\PartScope-Models"
.\model.cmd list
.\model.cmd verify
```

With a source installation use `npm run model --` in place of `.\model.cmd`. Append `--root D:\PS-Test\library` to select a separate test library. A batch commits one package at a time. Successful imports survive a later failure. Fix the failed items and rerun the command.

## Check a build

Back up the library and work orders first. Use packages from the [same release](https://github.com/PartScope/PartScope-Models/releases/latest). Compare each download with `SHA256SUMS` using `Get-FileHash -Algorithm SHA256 <path>` in PowerShell. Find IDs and sources in the [model directory](https://partscope-models.madtom.us/?lang=en).

For the [NH-C14S example](https://partscope.madtom.us/?lang=en#build/demo/nh-c14s), use the T1 Reference, MPG Z890I EDGE TI WIFI, Core Ultra 5 225F, ValueRAM KVR56U46BS8-16, bare 990 PRO, GeForce RTX 5070 FE, SF1000 and NH-C14S. Check the AC inlet and clearances after rotating the cooler. Recheck fit if the board or case revision changes. Missing data leaves some checks open.

See [CPU inspection](processors.md) for package undersides, lid removal and die views. Some views depend on model availability and source rights.

## Update one product

This example starts with 1.0.1 installed and stages an already reviewed 1.1.0. Use versions you have. Switch after testing and roll back with the same command or **Switch version** in Packages.

```powershell
.\model.cmd check "D:\Models\rocket-2230-1.1.0.psmodel"
.\model.cmd install "D:\Models\rocket-2230-1.1.0.psmodel" --stage
.\model.cmd switch rocket-2230 1.1.0
.\model.cmd switch rocket-2230 1.0.1
.\model.cmd history
```

Disabling hides a model from the atlas and picker. Removing preserves files and history for restoration and does not reclaim disk space. Saved builds remember missing IDs. Enable or restore the package and reopen the build.

```powershell
.\model.cmd disable rocket-2230
.\model.cmd enable rocket-2230
.\model.cmd remove rocket-2230
.\model.cmd restore rocket-2230
.\model.cmd export rocket-2230 --out D:\Exports\rocket.psmodel
```

Public export omits private files and work orders. Store local backups created with `export <id> --local --out <path>` separately.
