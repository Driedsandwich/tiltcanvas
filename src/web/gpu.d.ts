interface Navigator {
  readonly gpu?: {
    requestAdapter(): Promise<{ info?: { isFallbackAdapter?: boolean } } | null>
  }
}
