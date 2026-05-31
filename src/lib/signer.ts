import { spawnSync } from 'child_process'
import fs from 'fs/promises'
import { executeCommand } from './exec'
import { getJavaPaths } from './java'
import path from 'path'

export interface Keystore {
  storeFile: string
  storePassword: string
  keyAlias: string
  keyPassword: string
  validity?: number
  dname?: Dname
}

export interface Dname {
  firstAndLastName?: string
  organizationalUnit?: string
  organization?: string
  cityOrLocality?: string
  stateOrProvince?: string
  countryCode?: string
}

export interface KeystoreVerificationResult {
  valid: boolean
  errors: string[]
}

export const getKeyProperties = async (keyPropertiesPath: string): Promise<Keystore | undefined> => {
  const keystore: Keystore = {
    storeFile: '',
    storePassword: '',
    keyAlias: '',
    keyPassword: ''
  }

  try {
    await fs.access(keyPropertiesPath)
  } catch (_error) {
    console.error(`Key properties not found at: ${keyPropertiesPath}`)
    return
  }

  const keyPropertiesContent = await fs.readFile(keyPropertiesPath, 'utf8')
  const keyPropertiesLines = keyPropertiesContent
    .split('\n')
    .filter((line) => line.trim().length > 0)

  for (const line of keyPropertiesLines) {
    const [key, value] = line.split('=')
    if (key === 'storeFile') {
      keystore.storeFile = value.trim()
    }
    if (key === 'storePassword') {
      keystore.storePassword = value.trim()
    }
    if (key === 'keyAlias') {
      keystore.keyAlias = value.trim()
    }
    if (key === 'keyPassword') {
      keystore.keyPassword = value.trim()
    }
  }

  console.log('Get key properties at: ', keyPropertiesPath)

  return keystore
}

export const saveKeyProperties = async (keyPropertiesPath: string, keystore: Keystore): Promise<void> => {
  try {
    console.log('Saving key properties', keyPropertiesPath)

    const keyPropertiesContent = `storeFile=${keystore.storeFile}\nstorePassword=${keystore.storePassword}\nkeyAlias=${keystore.keyAlias}\nkeyPassword=${keystore.keyPassword}`
    await fs.writeFile(keyPropertiesPath, keyPropertiesContent, 'utf8')
  } catch (error) {
    console.error(`Error saving key properties: ${error}`)
  }
}

export const dnameToString = (dname: Dname): string | undefined => {
  const dnameParts: string[] = []

  if (dname.firstAndLastName?.length === 0) return

  if (dname.firstAndLastName && dname.firstAndLastName.length > 0) {
    dnameParts.push(`CN=${dname.firstAndLastName}`)
  }
  if (dname.organizationalUnit && dname.organizationalUnit.length > 0) {
    dnameParts.push(`OU=${dname.organizationalUnit}`)
  }
  if (dname.organization && dname.organization.length > 0) {
    dnameParts.push(`O=${dname.organization}`)
  }
  if (dname.cityOrLocality && dname.cityOrLocality.length > 0) {
    dnameParts.push(`L=${dname.cityOrLocality}`)
  }
  if (dname.stateOrProvince && dname.stateOrProvince.length > 0) {
    dnameParts.push(`ST=${dname.stateOrProvince}`)
  }
  if (dname.countryCode && dname.countryCode.length > 0) {
    dnameParts.push(`C=${dname.countryCode}`)
  }
  return dnameParts.join(',')
}

export const createKeystore = async (
  keytoolPath: string,
  keystore: Keystore,
  overWrite: boolean = false
): Promise<Keystore | undefined> => {
  const hasKeystore = await fs
    .access(keystore.storeFile)
    .then(() => true)
    .catch(() => false)

  if (hasKeystore) {
    if (!overWrite) return
    await fs.rm(keystore.storeFile, { force: true })
  }

  if (!keystore.validity) return

  const validity = (keystore.validity * 365).toString()

  if (!keystore.dname) return

  const dname = dnameToString(keystore.dname)

  if (!dname) return

  try {
    await executeCommand(
      keytoolPath ?? 'keytool',
      [
        '-genkey',
        '-v',
        '-keystore',
        keystore.storeFile,
        '-alias',
        keystore.keyAlias,
        '-keyalg',
        'RSA',
        '-keysize',
        '2048',
        '-validity',
        validity,
        '-storepass',
        keystore.storePassword,
        '-keypass',
        keystore.keyPassword,
        '-dname',
        dname
      ],
      'Keystore creation'
    )
    console.log('Keystore created successfully at:', keystore.storeFile)
  } catch (error) {
    console.error('Keystore creation failed', error)
    return
  }

  return keystore
}

export const verifyKeystore = async (
  keytoolPath: string | undefined,
  keyPropertiesPath: string,
  keystore: Keystore
): Promise<KeystoreVerificationResult> => {
  const result: KeystoreVerificationResult = { valid: true, errors: [] }
  const kt = keytoolPath ?? 'keytool'

  const storeFile = path.isAbsolute(keystore.storeFile)
    ? keystore.storeFile
    : path.resolve(path.dirname(keyPropertiesPath), keystore.storeFile)

  try {
    await fs.access(storeFile)
  } catch {
    result.errors.push(`Keystore file not found: ${storeFile}`)
    return { valid: false, errors: result.errors }
  }

  const langArg = '-J-Duser.language=en'
  let p = spawnSync(kt, ['-list', langArg, '-keystore', storeFile, '-storepass', keystore.storePassword], { encoding: 'utf8' })
  if (p.status !== 0) {
    const msg = (p.stderr || p.stdout || '').trim()
    result.errors.push(msg || `Failed to open keystore with given store password`)
    return { valid: false, errors: result.errors }
  }

  p = spawnSync(kt, ['-list', langArg, '-keystore', storeFile, '-storepass', keystore.storePassword, '-alias', keystore.keyAlias, '-keypass', keystore.keyPassword], { encoding: 'utf8' })
  if (p.status !== 0) {
    const msg = (p.stderr || p.stdout || '').trim()
    result.errors.push(msg || `Failed to access key alias "${keystore.keyAlias}" with given key password`)
    return { valid: false, errors: result.errors }
  }

  return result
}

export const signApk = async (
  javaPath: string,
  uberApkSignerPath: string,
  keystore: Keystore,
  inputPath: string,
  outputPath: string
): Promise<void> => {
  await executeCommand(
    javaPath,
    [
      '-jar',
      uberApkSignerPath,
      '-a',
      inputPath,
      '--out',
      outputPath,
      '--ks',
      keystore.storeFile,
      '--ksAlias',
      keystore.keyAlias,
      '--ksPass',
      keystore.storePassword,
      '--ksKeyPass',
      keystore.keyPassword
    ],
    'APK signing'
  )
}

export const createDebugKeystore = async (dataDir: string): Promise<Keystore | undefined> => {
  const keystorePath = path.join(dataDir, 'debug.keystore')
  const keystore: Keystore = {
    storeFile: keystorePath,
    storePassword: 'android',
    keyAlias: 'androiddebugkey',
    keyPassword: 'android'
  }

  const { keytoolPath } = await getJavaPaths(dataDir)

  if (!keytoolPath) {
    return
  }

  return await createKeystore(keytoolPath, keystore)
}
