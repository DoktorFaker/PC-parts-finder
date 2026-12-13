// Game consoles from skelbiu's "Žaidimų kompiuteriai" (consoles) section.
// Every listing there is a console or something for one; we only sort it by model.
import { normalize } from "../lib/match";

export interface ConsoleModel {
  id: string;
  name: string;
  brand: "sony" | "microsoft" | "nintendo" | "valve" | "other";
}

// Checked in order: the first match wins, so newer / more specific models come first.
const MODELS: Array<[ConsoleModel, RegExp]> = [
  [{ id: "ps5-pro", name: "PlayStation 5 Pro", brand: "sony" }, /\b(ps ?5|playstation ?5) pro\b/],
  [{ id: "ps5", name: "PlayStation 5", brand: "sony" }, /\b(ps ?5|playstation ?5|play station ?5)\b/],
  [{ id: "ps4-pro", name: "PlayStation 4 Pro", brand: "sony" }, /\b(ps ?4|playstation ?4) pro\b/],
  [{ id: "ps4", name: "PlayStation 4", brand: "sony" }, /\b(ps ?4|playstation ?4|play station ?4)\b/],
  [{ id: "ps3", name: "PlayStation 3", brand: "sony" }, /\b(ps ?3|playstation ?3)\b/],
  [{ id: "xbox-series-x", name: "Xbox Series X", brand: "microsoft" }, /\b(xbox )?series x\b/],
  [{ id: "xbox-series-s", name: "Xbox Series S", brand: "microsoft" }, /\b(xbox )?series s\b/],
  [{ id: "xbox-one", name: "Xbox One", brand: "microsoft" }, /\bxbox one\b/],
  [{ id: "xbox-360", name: "Xbox 360", brand: "microsoft" }, /\bxbox ?360\b/],
  [{ id: "switch-2", name: "Nintendo Switch 2", brand: "nintendo" }, /\bswitch ?2\b/],
  [{ id: "switch-oled", name: "Nintendo Switch OLED", brand: "nintendo" }, /\bswitch oled\b|\boled switch\b/],
  [{ id: "switch-lite", name: "Nintendo Switch Lite", brand: "nintendo" }, /\bswitch lite\b/],
  [{ id: "switch", name: "Nintendo Switch", brand: "nintendo" }, /\b(nintendo )?switch\b/],
  [{ id: "steam-deck", name: "Steam Deck", brand: "valve" }, /\bsteam ?deck\b/],
  [{ id: "retro", name: "Retro (PS1/PS2, Wii, Sega, Game Boy…)", brand: "other" }, /\b(retro|ps ?1|ps ?2|playstation ?[12]|psp|ps vita|wii u?|game ?cube|game ?boy|3ds|2ds|nds|sega|nes|snes|n64|dendy|atari)\b/],
];

export const CONSOLE_MODELS: ConsoleModel[] = MODELS.map(([m]) => m);
export const CONSOLE_BY_ID = new Map(CONSOLE_MODELS.map((m) => [m.id, m]));

/** Controllers, games, VR, cables…: not a console itself. */
const ACCESSORY = /\b(pultel\w*|pultas|pult\w*|controller\w*|dualsense|dualshock|joystick\w*|valdikl\w*|vairas|vair\w*|ausines|headset|zaidim(as|ai|u)|diskas|diskai|game|games|vr|kamera|camera|stoval\w*|kroviklis|ikroviklis|charging|krovimo|laidas|kabel\w*|deklas|deklai|case|skin\w*|lipduk\w*|ventiliator\w*|ausintuv\w*|maitinimo blok\w*)\b/;
/** Words that say the console itself is (also) for sale. */
const WHOLE_CONSOLE = /\b(konsol\w*|console|slim|fat|digital|disc|edition|komplekt\w*|\d+ ?(gb|tb))\b/;
const SHOP = /\b(parduotuv\w*|e ?shop|garantij\w* \d+ ?men|supirk\w*|supirkimas|remont\w*|taisym\w*|atrisim\w*|rakinim\w*|chip\w*|cipav\w*)\b/;
const SWAP_EXTRA = /\b(keisciau|keisiu|mainyciau|mainais)\b/;

export interface ConsoleClass {
  partId: string | null;
  accessory: boolean;
  flags: string[];
}

/** Sort a consoles-section listing: which console, accessory or not, and what to hide. */
export function classifyConsole(title: string): ConsoleClass {
  const t = normalize(title);
  const hit = MODELS.find(([, re]) => re.test(t));
  // "PS5 su 2 pulteliais" / "PS5 + žaidimai" is a console with extras; "PS5 pultelis su krovikliu" is a controller.
  const t2 = normalize(title.replace(/\+/g, " su "));
  const accAt = t2.search(ACCESSORY);
  const withAt = t2.search(/\b(su|ir|with)\b/);
  const accessory = accAt >= 0 && !WHOLE_CONSOLE.test(t) && (withAt < 0 || accAt < withAt || !hit);
  const flags: string[] = [];
  if (SHOP.test(t)) flags.push("shop");
  if (SWAP_EXTRA.test(t)) flags.push("wanted");
  return { partId: accessory ? "accessory" : hit ? hit[0].id : null, accessory, flags };
}

export const ACCESSORY_MODEL: ConsoleModel = { id: "accessory", name: "Controllers, games & accessories", brand: "other" };
CONSOLE_BY_ID.set(ACCESSORY_MODEL.id, ACCESSORY_MODEL);
