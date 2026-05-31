import { BuildInfo, BuildResult } from "."


export const buildSource = async (_info: BuildInfo): Promise<BuildResult> => {
  return { success: false, message: 'Source build not yet implemented' }
}
