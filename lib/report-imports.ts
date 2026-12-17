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
}

export type ImportedExcelFile = {
  id: string
  filename: string
  rowCount: number
  uploadedBy: string
  createdAt: string
}
