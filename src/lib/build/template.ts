import fs from 'fs/promises'
import path from 'path'
import { signApk } from '../signer'
import { copyDir, replaceTextInFolder } from '../files'
import { getJavaPaths } from '../java'
import { executeCommand } from '../exec'
import { BuildInfo, BuildResult } from '.'

export const buildTemplate = async ({
  projectInfo,
  projectPath,
  outputPath,
  dataDir,
  keystore,
  templateEnginePath,
  onProgress,
}: BuildInfo): Promise<BuildResult> => {
  const apkEditorPath = path.join(dataDir, 'APKEditor.jar')

  try {
    await fs.access(apkEditorPath)
  } catch (error) {
    console.error(`APKEditor not found at: ${apkEditorPath}`)
    onProgress({ message: 'apkeditor_not_found', stage: 'ERROR', percentage: 100 })
    return {
      success: false,
      message: 'APKEditor not found',
      error
    }
  }

  const uberApkSignerPath = path.join(dataDir, 'uber-apk-signer.jar')

  try {
    await fs.access(uberApkSignerPath)
  } catch (error) {
    console.error(`uber-apk-signer not found at: ${uberApkSignerPath}`)
    onProgress({ message: 'uber_apk_signer_not_found', stage: 'ERROR', percentage: 100 })
    return {
      success: false,
      message: 'uber-apk-signer not found',
      error
    }
  }

  const webgalTemplateApkPath = path.join(dataDir, 'webgal-template.apk')

  try {
    await fs.access(webgalTemplateApkPath)
    console.log(`WebGAL template found at: ${webgalTemplateApkPath}`)
  } catch (_error) {
    console.error(`WebGAL template not found at: ${webgalTemplateApkPath}`)
    onProgress({ message: 'webgal_template_not_found', stage: 'ERROR', percentage: 100 })
    return {
      success: false,
      message: 'WebGAL template not found'
    }
  }

  const { javaPath, keytoolPath } = await getJavaPaths(dataDir)

  if (!javaPath || !keytoolPath) {
    console.error('JDK not found')
    onProgress({ message: 'jdk_not_found', stage: 'ERROR', percentage: 100 })
    return {
      success: false,
      message: 'JDK not found'
    }
  }

  const buildPath = path.join(outputPath, 'build')

  const { appName, packageName, versionName, versionCode } = projectInfo

  const apkFileName = [packageName, versionName, `build${versionCode}`].join('-')
  const unsignedApkPath = path.join(outputPath, `${apkFileName}-unsigned.apk`)

  console.log('\x1b[96m')
  console.log(`App name: ${appName}`)
  console.log(`Package name: ${packageName}`)
  console.log(`Version: ${versionName} (${versionCode})`)
  console.log(`Output directory: ${outputPath}`)
  console.log('\x1b[0m')

  onProgress({ message: 'cleaning_build_dir', stage: 'RUNNING', percentage: 10 })

  try {
    await fs.rm(buildPath, { recursive: true, force: true })
    await fs.rm(unsignedApkPath, { force: true })
  } catch (_) {
    /* empty */
  }

  onProgress({ message: 'decompiling_template_apk', stage: 'RUNNING', percentage: 20 })

  // 反编译apk
  try {
    await executeCommand(
      javaPath ?? 'java',
      ['-jar', apkEditorPath, 'd', '-i', webgalTemplateApkPath, '-o', buildPath],
      'APK decompilation'
    )
  } catch (error) {
    console.error('APK decompilation failed', error)
    onProgress({ message: 'apk_decompilation_failed', stage: 'ERROR', percentage: 100 })
    return {
      success: false,
      message: 'APK decompilation failed',
      error
    }
  }

  console.log('\x1b[93m%s\x1b[0m', '\nStarting to replace assets...\n')

  onProgress({ message: 'replacing_assets', stage: 'RUNNING', percentage: 30 })

  try {
    // 替换包名
    await replaceTextInFolder(buildPath, 'com.openwebgal.demo', packageName)
    await replaceTextInFolder(buildPath, 'com/openwebgal/demo', packageName.replace(/\./g, '/'))

    // 替换游戏名
    await replaceTextInFolder(
      buildPath,
      '<string name="app_name">WebGAL</string>',
      `<string name="app_name">${projectInfo.appName}</string>`
    )

    // 替换版本信息
    await replaceTextInFolder(
      buildPath,
      'android:versionCode="1"',
      `android:versionCode="${projectInfo.versionCode}"`
    )
    await replaceTextInFolder(
      buildPath,
      'android:versionName="1.0"',
      `android:versionName="${projectInfo.versionName}"`
    )

    console.log('Replacement completed')

    // 查找实际的包路径
    let sourcePath = ''
    let found = false

    // 可能的路径列表
    const possiblePaths = [
      path.join(buildPath, 'smali', 'classes', 'com', 'openwebgal', 'demo'),
      path.join(buildPath, 'smali', 'classes2', 'com', 'openwebgal', 'demo')
    ]

    for (const pathToCheck of possiblePaths) {
      try {
        await fs.access(pathToCheck)
        sourcePath = pathToCheck
        found = true
        console.log(`Found package directory at: ${sourcePath}`)
        break
      } catch (_error) {
        /* empty */
      }
    }

    if (!found) {
      console.error('Could not find package directory in decompiled APK')
      return {
        success: false,
        message: 'Could not find package directory in decompiled APK'
      }
    }

    // 移动文件夹
    const packagePath = packageName.split('.')
    const targetDir = path
      .dirname(sourcePath)
      .replace(/com(\/|\\)openwebgal/, packagePath.slice(0, -1).join(path.sep))
    const targetPath = path.join(targetDir, packagePath[packagePath.length - 1])

    // 确保目标目录存在
    await fs.mkdir(targetDir, { recursive: true })

    console.log(`Moving files from ${sourcePath} to ${targetPath}`)
    await fs.rename(sourcePath, targetPath)
    console.log('Files moved successfully')

    // 复制引擎
    if (!templateEnginePath) {
      console.error('Template engine path is required (--template-engine)')
      onProgress({ message: 'template_engine_not_found', stage: 'ERROR', percentage: 100 })
      return { success: false, message: 'Template engine path is required' }
    }
    const engineSrcPath = templateEnginePath
    const engineDestPath = path.join(buildPath, 'root', 'assets', 'webgal')

    console.log(`Copying engine from ${engineSrcPath} to ${engineDestPath}`)
    onProgress({ message: 'copying_engine', stage: 'RUNNING', percentage: 35 })

    try {
      await fs.access(engineSrcPath)
    } catch {
      console.error(`Template engine not found at: ${engineSrcPath}`)
      onProgress({ message: 'template_engine_not_found', stage: 'ERROR', percentage: 100 })
      return { success: false, message: 'Template engine not found' }
    }

    await copyDir(engineSrcPath, engineDestPath)
    console.log('Engine copied successfully')

    // 删除不需要的文件
    await fs.rm(path.join(engineDestPath, 'game'), { recursive: true, force: true })
    await fs.rm(path.join(engineDestPath, 'webgal-serviceworker.js'), {
      recursive: true,
      force: true
    })
    await fs.rm(path.join(engineDestPath, 'icons'), { recursive: true, force: true })

    // 复制游戏资源
    const webgalSrcPath = path.join(projectPath, 'game')
    const webgalDestPath = path.join(buildPath, 'root', 'assets', 'webgal', 'game')

    console.log(`Copying game resources from ${webgalSrcPath} to ${webgalDestPath}`)
    onProgress({ message: 'copying_game_assets', stage: 'RUNNING', percentage: 40 })

    await copyDir(webgalSrcPath, webgalDestPath)
    console.log('Game resources copied successfully')

    // 复制图标
    const iconsPath = path.join(projectPath, 'icons', 'android')
    const resPath = path.join(buildPath, 'resources', 'package_1', 'res')

    const iconSrcIsExists = await fs
      .access(path.join(iconsPath, 'ic_launcher-playstore.png'))
      .then(() => true)
      .catch(() => false)

    if (iconSrcIsExists) {
      console.log(`Copying icons from ${iconsPath} to ${resPath}`)
      onProgress({ message: 'copying_icons', stage: 'RUNNING', percentage: 60 })
      await copyDir(iconsPath, resPath)
    } else {
      console.log('Skip copying icons')
    }
  } catch (error) {
    console.error('Error replacing assets', error)
    onProgress({ message: 'replacing_assets_failed', stage: 'ERROR', percentage: 100 })
    return {
      success: false,
      message: 'Error replacing assets',
      error
    }
  }

  onProgress({ message: 'building_apk', stage: 'RUNNING', percentage: 70 })

  // 构建apk
  try {
    await executeCommand(
      javaPath ?? 'java',
      ['-jar', apkEditorPath, 'b', '-i', buildPath, '-o', unsignedApkPath],
      'Build APK'
    )

    // console.log('Cleaning build path')
    // await fs.rm(buildPath, { recursive: true, force: true })
  } catch (error) {
    console.error('Build APK failed', error)
    onProgress({ message: 'build_apk_failed', stage: 'ERROR', percentage: 100 })
    return {
      success: false,
      message: 'Build APK failed',
      error
    }
  }

  onProgress({ message: 'signing_apk', stage: 'RUNNING', percentage: 90 })

  // 签名
  if (javaPath && uberApkSignerPath && keystore) {
    try {
      await signApk(javaPath, uberApkSignerPath, keystore, unsignedApkPath, outputPath)
    } catch (error) {
      console.error('APK signing failed', error)
      onProgress({
        message: 'apk_signing_failed_check_info',
        stage: 'ERROR',
        percentage: 100
      })
      return {
        success: false,
        message: 'APK signing failed',
        error
      }
    }

    await fs.rm(unsignedApkPath, { force: true })

    onProgress({ message: 'completed', stage: 'COMPLETED', percentage: 100 })

    return {
      success: true,
      message: 'Build successful',
      path: outputPath
    }
  }

  onProgress({ message: 'completed', stage: 'COMPLETED', percentage: 100 })

  return {
    success: true,
    message: 'Build successful',
    path: outputPath
  }
}
