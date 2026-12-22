import { ActionParams, UploadFileRequest } from "../contracts"
import { nextFileChooser } from "../fileChoosers"

export async function uploadFile({ pageManager, params }: ActionParams<UploadFileRequest>) {
  const files = params.files.map(file => ({
    name: file.name,
    mimeType: file.mimeType,
    buffer: Buffer.from(file.base64Data, "base64"),
  }))

  const fileChooser = await nextFileChooser(pageManager.activePage)

  await fileChooser.setFiles(files)
}
