import type { NativeJobDescriptor, NativePdfResult, NativeStage } from '../shared/native-pdf.js'

export interface NativeAdapterRequest {
  descriptor: NativeJobDescriptor
  inputPaths: readonly string[]
  outputPath: string
  signal: AbortSignal
  /** Absolute monotonic deadline from performance.now(), including staging. */
  deadline: number
  onStage: (stage: NativeStage) => void
}

export type NativePdfAdapter = (request: NativeAdapterRequest) => Promise<NativePdfResult>
