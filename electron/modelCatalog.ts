export interface CatalogModel {
  id: string;
  name: string;
  family: string;
  quantization: string;
  fileName: string;
  downloadUrl: string;
  sourcePageUrl: string;
  sizeBytes: number;
  sizeLabel: string;
  minTotalRamGB: number;
  estimatedRuntimeRamGB: number;
  recommendedDiskSpaceGB: number;
  license: string;
  sha256: string;
  summary: string;
}

/**
 * Verified 100% Apache-2.0 open-source quantized GGUF models hosted directly by their
 * official authors on Hugging Face. Sized specifically for CPU inference on modest
 * Windows laptops (e.g., Intel Core i5-8265U / 12 GB RAM / integrated graphics).
 */
export const MODEL_CATALOG: readonly CatalogModel[] = [
  {
    id: 'qwen2.5-0.5b-instruct-q4_k_m',
    name: 'Qwen 2.5 0.5B Instruct (Ultra-Light)',
    family: 'Qwen 2.5',
    quantization: 'Q4_K_M',
    fileName: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    sourcePageUrl: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    sizeBytes: 491400032,
    sizeLabel: '469 MB',
    minTotalRamGB: 4,
    estimatedRuntimeRamGB: 0.9,
    recommendedDiskSpaceGB: 1.0,
    license: 'Apache-2.0',
    sha256: '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db',
    summary: 'Fastest download and quickest CPU replies (~469 MB). Ideal for low-RAM PCs or heavy multitasking.',
  },
  {
    id: 'qwen2.5-1.5b-instruct-q4_k_m',
    name: 'Qwen 2.5 1.5B Instruct (Recommended)',
    family: 'Qwen 2.5',
    quantization: 'Q4_K_M',
    fileName: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    sourcePageUrl: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF',
    sizeBytes: 1117320736,
    sizeLabel: '1.04 GB',
    minTotalRamGB: 8,
    estimatedRuntimeRamGB: 1.7,
    recommendedDiskSpaceGB: 2.0,
    license: 'Apache-2.0',
    sha256: '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e',
    summary: 'Best balance of intelligence, personality, coding help, and smooth CPU speed on 8–12 GB laptops.',
  },
  {
    id: 'smollm2-1.7b-instruct-q4_k_m',
    name: 'SmolLM2 1.7B Instruct (Conversational)',
    family: 'SmolLM2',
    quantization: 'Q4_K_M',
    fileName: 'smollm2-1.7b-instruct-q4_k_m.gguf',
    downloadUrl:
      'https://huggingface.co/HuggingFaceTB/SmolLM2-1.7B-Instruct-GGUF/resolve/main/smollm2-1.7b-instruct-q4_k_m.gguf',
    sourcePageUrl: 'https://huggingface.co/HuggingFaceTB/SmolLM2-1.7B-Instruct-GGUF',
    sizeBytes: 1055609824,
    sizeLabel: '1.01 GB',
    minTotalRamGB: 8,
    estimatedRuntimeRamGB: 1.7,
    recommendedDiskSpaceGB: 2.0,
    license: 'Apache-2.0',
    sha256: 'decd2598bc2c8ed08c19adc3c8fdd461ee19ed5708679d1c54ef54a5a30d4f33',
    summary: 'Compact on-device conversational model by HuggingFaceTB with playful everyday chat.',
  },
];

export function findCatalogModel(modelId: string): CatalogModel | undefined {
  return MODEL_CATALOG.find((m) => m.id === modelId);
}
