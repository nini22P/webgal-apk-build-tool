import { getProjectInfo, isValidPackageName, type ProjectInfo } from '../project'
import { getKeyProperties, type Keystore } from '../signer'
import { buildTemplate } from './template'
import { buildSource } from './source'
import { type Translations } from '../../locales/i18n'



export type BuildMethod = 'template' | 'source'

export interface BuildInfo {
  projectInfo: ProjectInfo
  projectPath: string
  outputPath: string
  dataDir: string
  keystore?: Keystore
  templateEnginePath?: string
  onProgress: ProgressCallback
}

export interface BuildResult {
  success: boolean
  message: string
  path?: string
  error?: unknown
}

export type BuildStage =
  | 'NOT_STARTED'
  | 'INITIALIZING'
  | 'RUNNING'
  | 'WARNING'
  | 'ERROR'
  | 'COMPLETED'

export interface ProgressData {
  message: keyof Translations
  stage: BuildStage
  percentage: number
}

export type ProgressCallback = (progressData: ProgressData) => void

const noOpProgress: ProgressCallback = () => { }

export const buildApk = async (
  method: BuildMethod,
  projectPath: string,
  outputPath: string,
  keyPropertiesPath: string,
  dataDir: string,
  templateEnginePath?: string,
  onProgress: ProgressCallback = noOpProgress
): Promise<BuildResult> => {
  onProgress({ message: 'initializing', stage: 'INITIALIZING', percentage: 0 })

  const projectInfo = await getProjectInfo(projectPath)

  onProgress({ message: 'checking_project_info', stage: 'RUNNING', percentage: 5 })

  if (!projectInfo) {
    onProgress({ message: 'project_info_not_found', stage: 'ERROR', percentage: 100 })
    return { success: false, message: '' }
  }

  if (!projectInfo.appName) {
    onProgress({ message: 'app_name_not_found', stage: 'ERROR', percentage: 100 })
    return { success: false, message: 'App name not found' }
  }

  if (!isValidPackageName(projectInfo.packageName)) {
    onProgress({ message: 'package_name_invalid', stage: 'ERROR', percentage: 100 })
    return { success: false, message: 'Package name is invalid' }
  }

  if (!projectInfo.packageName) {
    onProgress({ message: 'package_name_not_found', stage: 'ERROR', percentage: 100 })
    return { success: false, message: 'Package name not found' }
  }

  if (!projectInfo.versionName) {
    onProgress({ message: 'version_name_not_found', stage: 'ERROR', percentage: 100 })
    return { success: false, message: 'Version name not found' }
  }

  if (!projectInfo.versionCode) {
    onProgress({ message: 'version_code_error', stage: 'ERROR', percentage: 100 })
    return { success: false, message: 'Version code error' }
  }

  let keystore: Keystore | undefined = await getKeyProperties(keyPropertiesPath)

  if (
    !keystore ||
    !keystore.storeFile ||
    !keystore.storePassword ||
    !keystore.keyAlias ||
    !keystore.keyPassword
  ) {
    onProgress({ message: 'keystore_info_missing_skip_signing', stage: 'WARNING', percentage: 10 })
    console.error('\nKeystore info missing, skip signing')
    keystore = undefined
  }

  const buildInfo: BuildInfo = {
    projectInfo,
    projectPath,
    outputPath,
    dataDir,
    keystore,
    onProgress,
    templateEnginePath
  }

  onProgress({ message: 'preparing', stage: 'RUNNING', percentage: 10 })

  if (method === 'template') {
    return buildTemplate(buildInfo)
  }
  return buildSource(buildInfo)
}
