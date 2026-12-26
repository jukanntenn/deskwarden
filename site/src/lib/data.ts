export const REPO_URL = 'https://github.com/jukanntenn/deskwarden';
export const RELEASES_URL = `${REPO_URL}/releases/latest`;

export interface DemoItem {
  name: string;
  username: string;
  /** Fake secret — never rendered as text, the input masks it as bullets. */
  password: string;
  icon: 'globe' | 'mail' | 'key';
  favorite?: boolean;
}

/** Sample vault for the hero simulation. Generic names, no real brands' logins. */
export const DEMO_ITEMS: DemoItem[] = [
  {
    name: 'github.com',
    username: 'mai@example.com',
    password: 'gh_Tw9!qL24vXm#7',
    icon: 'globe',
    favorite: true,
  },
  { name: 'gitlab.com', username: 'mai@example.com', password: 'gL8$pZ3wR!tKv2', icon: 'globe' },
  {
    name: 'gmail.com',
    username: 'm.otten@gmail.com',
    password: 'gm-Aq5&yU1sE9!',
    icon: 'mail',
  },
  { name: 'Outlook', username: 'mai@example.com', password: '0ut!L00k-42#fair', icon: 'mail' },
  {
    name: 'Online Banking',
    username: 'm.otten',
    password: 'B4nk!9r8Lq2&wZ',
    icon: 'globe',
    favorite: true,
  },
  { name: 'Work VPN', username: 'm.otten', password: 'vPn#7Xe!5RtqL1', icon: 'key' },
  { name: 'acme.example', username: 'mai', password: '4cm3!Ex-99wQ', icon: 'globe' },
  { name: 'Steam', username: 'silent_w', password: 'st3@m!Hq7Ld0', icon: 'globe' },
];

export const FAQS: Array<[question: string, answer: string]> = [
  [
    'Does Deskwarden ever see my passwords?',
    'No. Every Bitwarden operation spawns a short-lived bw.exe process, and decrypted secrets exist only inside that process. The UI receives item names and usernames — passwords are stripped before anything crosses into the web layer.',
  ],
  [
    'Do I need the Bitwarden CLI?',
    'Yes — bw is the engine and Deskwarden is the steering wheel. Install it once (winget install Bitwarden.CLI), log in, and Deskwarden handles the rest.',
  ],
  [
    "How is this different from the browser extension's autofill?",
    'Extensions only reach web pages. Deskwarden fills native apps, terminals, and every other window the keyboard can type into — through the same Win32 input path, without ever touching the clipboard.',
  ],
  [
    'Why Windows only?',
    'The fill path is Win32 SendInput and the secret layer uses Windows DPAPI. Version 1 does one platform properly; anything else is out of scope for now.',
  ],
  [
    'Is this an official Bitwarden product?',
    'No. Deskwarden is an independent, MIT-licensed community tool. Bitwarden is a registered trademark of Bitwarden, Inc.',
  ],
  [
    'What happens when the vault is locked?',
    'The overlay never appears. The hotkey routes you to the unlock screen instead, and a locked session never exposes item data.',
  ],
];
