import path from 'path'
import fs from 'fs/promises'
import { findExecutable } from './exec'

export interface BuildToolsPaths {
  apksignerPath?: string
  zipalignPath?: string
}

export interface JavaPaths {
  javaPath?: string
  keytoolPath?: string
}

export const getJavaPaths = async (dataDir: string): Promise<JavaPaths> => {
  let javaPath: string | undefined = undefined
  let keytoolPath: string | undefined = undefined

  javaPath = await findExecutable('java')
  keytoolPath = await findExecutable('keytool')

  if (javaPath && keytoolPath) {
    return { javaPath, keytoolPath }
  }

  switch (process.platform) {
    case 'win32':
      javaPath = path.join(dataDir, 'jdk', 'bin', 'java.exe')
      keytoolPath = path.join(dataDir, 'jdk', 'bin', 'keytool.exe')
      break
    case 'darwin':
      javaPath = path.join(dataDir, 'jdk', 'Contents', 'Home', 'bin', 'java')
      keytoolPath = path.join(dataDir, 'jdk', 'Contents', 'Home', 'bin', 'keytool')
      break
    case 'linux':
      javaPath = path.join(dataDir, 'jdk', 'bin', 'java')
      keytoolPath = path.join(dataDir, 'jdk', 'bin', 'keytool')
      break
    default:
      console.error('Unsupported operating system:', process.platform)
      process.exit(1)
  }

  const hasJava = await fs
    .access(javaPath)
    .then(() => true)
    .catch(() => false)

  const hasKeytool = await fs
    .access(keytoolPath)
    .then(() => true)
    .catch(() => false)

  return {
    javaPath: hasJava ? javaPath : undefined,
    keytoolPath: hasKeytool ? keytoolPath : undefined
  }
}
