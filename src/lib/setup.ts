import * as path from 'path'
import * as fs from 'fs/promises'
import fetch from 'node-fetch'
import extract from 'extract-zip'
import * as tar from 'tar'
import { checkDep } from './doctor'

export type Platform = 'windows' | 'mac' | 'linux'

interface DownloadableFile {
  name: string
  url: string
  fileName: string
}

const downloadFile = async (url: string, destPath: string): Promise<void> => {
  console.log(`Download ${url} to ${destPath}`)
  try {
    const response = await fetch(url)

    if (!response.ok) {
      throw new Error(`Failed to download ${url}: ${response.statusText}`)
    }

    const arrayBuffer = await response.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    await fs.writeFile(destPath, buffer)
    console.log(`Successfully downloaded ${url} to ${destPath}`)
  } catch (error) {
    console.error(`Error downloading file from ${url}:`, error)
    throw error
  }
}

const ensureDir = async (dirPath: string): Promise<void> => {
  try {
    await fs.mkdir(dirPath, { recursive: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      console.error(`Error ensuring directory ${dirPath}:`, error)
      throw error
    }
  }
}

const downloadJDK = async (destDir: string, platform: Platform): Promise<void> => {
  const jdkUrl = `https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.7%2B6/OpenJDK21U-jdk_x64_${platform}_hotspot_21.0.7_6.${platform === 'windows' ? 'zip' : 'tar.gz'}`
  const jdkFileName = `jdk-21.${platform === 'windows' ? 'zip' : 'tar.gz'}`
  const jdkDestPath = path.join(destDir, jdkFileName)

  await downloadFile(jdkUrl, jdkDestPath)

  if (platform === 'windows') {
    await extractZip(jdkDestPath, destDir)
  } else {
    await extractTarGz(jdkDestPath, destDir)
  }

  await fs.rename(path.join(destDir, `jdk-21.0.7+6`), path.join(destDir, 'jdk'))
  await fs.rm(jdkDestPath)
}

const extractZip = async (zipPath: string, destDir: string): Promise<void> => {
  try {
    await extract(zipPath, { dir: destDir })
    console.log('Extraction complete')
  } catch (error) {
    console.error('Error extracting zip:', error)
  }
}

const extractTarGz = async (tarGzPath: string, destDir: string): Promise<void> => {
  try {
    await tar.x({
      file: tarGzPath,
      cwd: destDir
    })
    console.log(`Extraction of ${tarGzPath} to ${destDir} complete.`)
  } catch (error) {
    console.error(`Error extracting tar.gz ${tarGzPath}:`, error)
    throw error
  }
}

const templateFiles: DownloadableFile[] = [
  {
    name: 'APKEditor.jar',
    url: 'https://github.com/REAndroid/APKEditor/releases/download/V1.4.3/APKEditor-1.4.3.jar',
    fileName: 'APKEditor.jar'
  },
  {
    name: 'uber-apk-signer.jar',
    url: 'https://github.com/patrickfav/uber-apk-signer/releases/download/v1.3.0/uber-apk-signer-1.3.0.jar',
    fileName: 'uber-apk-signer.jar'
  },
  {
    name: 'webgal-template.apk',
    url: 'https://github.com/OpenWebGAL/WebGAL-Android/releases/latest/download/webgal-template.apk',
    fileName: 'webgal-template.apk'
  }
]

const jdkNames = ['JDK (java)', 'JDK (keytool)']

export const setupSource = async (dataDir: string, platform: Platform): Promise<void> => {
  await ensureDir(dataDir)
  const deps = await checkDep(dataDir)
  const needJDK = deps.some((d) => jdkNames.includes(d.name) && !d.ok)
  if (needJDK) {
    await downloadJDK(dataDir, platform)
  }
}

export const setupTemplate = async (dataDir: string, platform: Platform): Promise<void> => {
  await ensureDir(dataDir)
  const deps = await checkDep(dataDir)

  for (const f of templateFiles) {
    const dep = deps.find((d) => d.name === f.name)
    if (!dep || !dep.ok) {
      await downloadFile(f.url, path.join(dataDir, f.fileName))
    }
  }

  const needJDK = deps.some((d) => jdkNames.includes(d.name) && !d.ok)
  if (needJDK) {
    await downloadJDK(dataDir, platform)
  }
}

export const downloadLib = async (dataDir: string, platform: Platform): Promise<void> => {
  await setupTemplate(dataDir, platform)
}

export function detectPlatform(): Platform {
  switch (process.platform) {
    case 'win32':
      return 'windows'
    case 'darwin':
      return 'mac'
    case 'linux':
      return 'linux'
    default:
      console.error('Unsupported operating system:', process.platform)
      process.exit(1)
  }
}
