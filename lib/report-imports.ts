export type ImportedReportRow = {
  date: string
  exportersRegistered: number
  exportersVerified: number
  exportersUnverified: number
  contracts: number
  ppjkRegistered: number
  ppjkVerified: number
  ppjkUnverified: number
  commodity: string
  time?: string
}

export type ImportedExcelFile = {
  id: string
  filename: string
  rowCount: number
  dates: string[]
  uploadedBy: string
  createdAt: string
}
