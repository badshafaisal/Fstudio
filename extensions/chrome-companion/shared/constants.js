export const DEFAULTS = {
  apiUrl: 'http://127.0.0.1:8000',
  appUrl: 'http://127.0.0.1:5173',
  theme: 'dark',
  activeProject: '',
};

export const AI_SITES = [
  { id: 'gemini', label: 'Gemini', url: 'https://gemini.google.com/app', match: 'gemini.google.com' },
  { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/', match: 'chatgpt.com' },
  { id: 'claude', label: 'Claude', url: 'https://claude.ai/new', match: 'claude.ai' },
  { id: 'aistudio', label: 'AI Studio', url: 'https://aistudio.google.com/', match: 'aistudio.google.com' },
  { id: 'perplexity', label: 'Perplexity', url: 'https://www.perplexity.ai/', match: 'perplexity.ai' },
  { id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com/', match: 'youtube.com' },
];

export const VIDEO_FORMATS = [
  { value: 'davinci_dnxhr_lb', label: 'DaVinci Free .mov (DNxHR LB · Compact)' },
  { value: 'davinci_dnxhr', label: 'DaVinci Free .mov (DNxHR SQ · Standard)' },
  { value: 'davinci_dnxhr_hq', label: 'DaVinci Free .mov (DNxHR HQ · High)' },
  { value: 'davinci_h264', label: 'DaVinci Studio .mov (H.264 + PCM)' },
  { value: 'original_mp4', label: 'Original .mp4 (Smallest · No convert)' },
];

export const AUDIO_FORMATS = [
  { value: 'audio_wav', label: 'WAV 48kHz PCM' },
  { value: 'audio_mp3', label: 'MP3 High Quality' },
];

export const QUALITY_OPTIONS = [
  { value: 'best', label: 'Best' },
  { value: '1080p', label: '1080p' },
  { value: '720p', label: '720p' },
  { value: '480p', label: '480p' },
];

export const SCRIPT_EXTS = new Set(['.md', '.txt', '.srt', '.vtt', '.json', '.csv', '.yaml', '.yml']);

export const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);

export const SAVE_EXT_OPTIONS = ['.md', '.txt', '.srt', '.json'];

export const PROMPT_TEMPLATES = [
  {
    id: 'raw',
    label: 'Copy raw text',
    wrap: (text) => text,
  },
  {
    id: 'polish',
    label: 'Copy + "Improve hook & clarity"',
    wrap: (text) =>
      `Improve the opening hook, pacing, and clarity of this video script while keeping my voice. Keep it concise and ready to read aloud:\n\n${text}`,
  },
  {
    id: 'shorts',
    label: 'Copy + "Turn into 60s Shorts"',
    wrap: (text) =>
      `Rewrite this into a punchy 60-second YouTube Shorts / Reels voiceover script with a strong 3-second hook and clean spoken lines:\n\n${text}`,
  },
  {
    id: 'bangla',
    label: 'Copy + "Natural Bangla voiceover"',
    wrap: (text) =>
      `Rewrite/translate this into natural, engaging spoken Bengali suitable for a YouTube voiceover:\n\n${text}`,
  },
];

export const BADGE_CLEAR_ALARM = 'fstudio-clear-badge';
