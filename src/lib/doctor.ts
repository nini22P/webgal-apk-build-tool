import fs from 'fs/promises'
import path from 'path'
import { getJavaPaths } from './java'

export interface DepResult {
  name: string
  path: string
  ok: boolean
}

export interface DoctorBranch {
  title: string
  items: DepResult[]
}

export async function checkDep(dataDir: string): Promise<DepResult[]> {
  const { javaPath, keytoolPath } = await getJavaPaths(dataDir)
  const javaExe = process.platform === 'win32' ? 'java.exe' : 'java'
  const keytoolExe = process.platform === 'win32' ? 'keytool.exe' : 'keytool'

  const apkEditor = path.join(dataDir, 'APKEditor.jar')
  const uberSigner = path.join(dataDir, 'uber-apk-signer.jar')
  const templateApk = path.join(dataDir, 'webgal-template.apk')

  const [hasApkEditor, hasUberSigner, hasTemplate] = await Promise.all([
    fs.access(apkEditor).then(() => true).catch(() => false),
    fs.access(uberSigner).then(() => true).catch(() => false),
    fs.access(templateApk).then(() => true).catch(() => false)
  ])

  return [
    { name: 'APKEditor.jar', path: apkEditor, ok: hasApkEditor },
    { name: 'uber-apk-signer.jar', path: uberSigner, ok: hasUberSigner },
    { name: 'webgal-template.apk', path: templateApk, ok: hasTemplate },
    { name: 'JDK (java)', path: javaPath ?? path.join(dataDir, 'jdk', 'bin', javaExe), ok: javaPath !== undefined },
    { name: 'JDK (keytool)', path: keytoolPath ?? path.join(dataDir, 'jdk', 'bin', keytoolExe), ok: keytoolPath !== undefined }
  ]
}

export async function doctor(dataDir: string): Promise<DoctorBranch[]> {
  const all = await checkDep(dataDir)
  const byName = (names: string[]) => all.filter((d) => names.includes(d.name))

  return [
    { title: 'Build: Source', items: byName(['JDK (java)', 'JDK (keytool)']) },
    { title: 'Build: Template', items: byName(['APKEditor.jar', 'uber-apk-signer.jar', 'webgal-template.apk', 'JDK (java)', 'JDK (keytool)']) }
  ]
}
