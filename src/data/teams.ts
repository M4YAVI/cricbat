export type Pattern = "plain" | "sash" | "hoops" | "pins" | "halves" | "chevron" | "fade" | "rays" | "shoulders" | "bolt";
export type BowlType = "fast" | "medium" | "off" | "leg";
export type CompId = "intl" | "dpl" | "sbl" | "alb";

export interface Kit {
  base: string;
  alt: string;
  trim: string;
  text: string;
  pants: string;
  cap: string;
  pattern: Pattern;
}
export interface Player {
  name: string;
  num: number;
  bat: number; // 0-100
  bowl?: BowlType;
  bowlSkill: number;
  lefty: boolean;
  keeper?: boolean;
  skin: string;
}
export interface Team {
  id: string;
  name: string;
  short: string;
  comp: CompId;
  kit: Kit;
  rating: number;
  players: Player[];
}
export interface Competition {
  id: CompId;
  name: string;
  tag: string;
  blurb: string;
  venues: string[];
}

export const COMPS: Competition[] = [
  { id: "intl", name: "World Cup", tag: "International", blurb: "Ten nations, two groups, semis and a final.", venues: ["mumbai", "melbourne", "london", "capetown", "lahore", "barbados", "dubai"] },
  { id: "dpl", name: "Desi Premier League", tag: "India", blurb: "Eight city franchises, night games, loud crowds.", venues: ["mumbai", "kolkata", "bengaluru", "dubai"] },
  { id: "sbl", name: "Southern Bash", tag: "Australia", blurb: "Big grounds, bouncy decks, summer evenings.", venues: ["melbourne", "perth", "sydney"] },
  { id: "alb", name: "Albion Blast", tag: "England", blurb: "County cricket under grey skies. The ball swings.", venues: ["london", "leeds", "birmingham"] },
];

const SKIN: Record<string, string[]> = {
  s: ["#8d5a3b", "#a06a45", "#7a4a2e", "#b57d55"],
  w: ["#e0ac86", "#d79f78", "#ecbd99", "#c98d66"],
  d: ["#4d2f20", "#5d3a28", "#3f261a", "#6d452f"],
};

const POS: { bat: number; bowl?: BowlType; skill: number; k?: boolean }[] = [
  { bat: 88, skill: 0 },
  { bat: 86, skill: 0 },
  { bat: 91, skill: 0 },
  { bat: 85, skill: 0 },
  { bat: 82, skill: 0, k: true },
  { bat: 80, bowl: "medium", skill: 74 },
  { bat: 72, bowl: "off", skill: 77 },
  { bat: 55, bowl: "leg", skill: 85 },
  { bat: 46, bowl: "fast", skill: 84 },
  { bat: 36, bowl: "fast", skill: 87 },
  { bat: 28, bowl: "fast", skill: 90 },
];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function squad(id: string, rating: number, names: string[], tone: string): Player[] {
  return names.map((name, i) => {
    const h = hash(id + name + i);
    const p = POS[i];
    const tones = SKIN[tone[h % tone.length]];
    return {
      name,
      num: 1 + (h % 98),
      bat: Math.round(p.bat + (rating - 84) * 0.8),
      bowl: p.bowl,
      bowlSkill: p.skill ? p.skill + (rating - 84) : 0,
      lefty: i === 1 || i === 6 || h % 7 === 0,
      keeper: p.k,
      skin: tones[(h >>> 5) % tones.length],
    };
  });
}

type Row = [string, string, string, number, Pattern, string, string, string, string, string, string, string, string];
// id, name, short, rating, pattern, base, alt, trim, text, pants, cap, skin tones, players
const INTL: Row[] = [
  ["ind", "India", "IND", 91, "shoulders", "#1f7fd6", "#0b3f8f", "#ff8a1f", "#ffffff", "#1b6fc0", "#0b3f8f", "s", "R. Malhotra,Y. Saxena,V. Rathore,S. Yadavan,R. Pantula,H. Desai,A. Solanki,K. Bhatt,A. Sidhu,M. Iqbal,J. Bhandari"],
  ["aus", "Australia", "AUS", 91, "sash", "#ffcf1a", "#0a5a3c", "#0a5a3c", "#0a4a32", "#ffcf1a", "#0a5a3c", "w", "T. Harding,D. Warwick,M. Marlowe,G. Maddern,J. Ingram,M. Stannard,A. Agnew,Z. Zanetti,P. Cumberland,M. Starling,J. Hazlett"],
  ["eng", "England", "ENG", 89, "chevron", "#13244f", "#c8202f", "#ff4a57", "#ffffff", "#13244f", "#13244f", "wwd", "P. Saltmarsh,B. Duckham,J. Rootes,H. Brookes,J. Buttle,B. Stokesby,L. Livingood,A. Rashford,J. Archdale,M. Woodley,R. Topham"],
  ["pak", "Pakistan", "PAK", 87, "fade", "#0f7a45", "#04331d", "#b7e36a", "#ffffff", "#0f7a45", "#04331d", "s", "B. Azmat,S. Ayubi,F. Zamir,I. Ahmadani,M. Rizwanullah,S. Shadman,I. Wasif,U. Qadri,N. Shahid,H. Raufi,S. Afridun"],
  ["rsa", "South Africa", "RSA", 88, "bolt", "#0c6b46", "#f4c22b", "#f4c22b", "#ffe27a", "#0c6b46", "#0c6b46", "wdd", "R. Hendriksen,Q. de Klerk,A. Markgraaf,T. Bavumane,H. Klaassens,M. Jansie,W. Mulderij,K. Maharani,K. Rabane,G. Coetzer,A. Nortman"],
  ["nzl", "New Zealand", "NZL", 87, "pins", "#17191c", "#2f3439", "#c9d1d6", "#ffffff", "#17191c", "#17191c", "wws", "F. Allenby,D. Conwell,K. Williams,D. Mitchum,T. Lathan,G. Phillipson,M. Santon,I. Sodhani,T. Southgate,L. Fergus,T. Boulter"],
  ["sri", "Sri Lanka", "SRI", 83, "rays", "#173c9c", "#0b2264", "#f5b82e", "#ffd65c", "#173c9c", "#0b2264", "s", "P. Nissanga,K. Pereira,K. Mendisa,C. Asalan,S. Samarawick,D. Shanakan,W. Hasarang,M. Theekshan,D. Chameeran,M. Pathiran,D. Madushan"],
  ["win", "West Indies", "WIN", 85, "sash", "#7a1230", "#4b0a1d", "#f3b43a", "#ffd470", "#7a1230", "#7a1230", "d", "B. Kingsley,E. Lewison,J. Charlesworth,S. Hetherly,N. Pooran-Bay,R. Powellson,A. Russet,A. Hosein-Cole,J. Holden,A. Josephs,O. McKoy-Reid"],
  ["ban", "Bangladesh", "BAN", 81, "halves", "#0a6b4d", "#c62838", "#e8475a", "#ffffff", "#0a6b4d", "#0a6b4d", "s", "T. Hasanat,L. Dasgupta,N. Shantanu,T. Hridoyan,J. Aliyev,M. Mahmudul,M. Mirazul,R. Hossaini,T. Ahmedul,S. Islamul,M. Rahmanul"],
  ["afg", "Afghanistan", "AFG", 84, "hoops", "#1b57c4", "#d32f3a", "#f04450", "#ffffff", "#1b57c4", "#d32f3a", "sw", "R. Gurbazi,I. Zadran-Khel,G. Naibzada,A. Omarzad,N. Zadgul,M. Nabizai,K. Janatgul,R. Khanzada,N. Haqyar,F. Farooqzai,N. Ahmadzai"],
];

const IN = "Khanna,Rawat,Tripathi,Gaikar,Samsonite,Parikh,Tewari,Chahar,Thakre,Sundar,Kulkarni,Menon,Reddy,Pillai,Nair,Joshi,Bose,Chopra,Gill-Arora,Verghese,Natarajan,Dubeyan,Mishra,Paragi,Hooda,Rana,Kishore,Unadkar,Garg,Shetty,Karnik,Bedi,Jaiswar,Bishnu,Arshad,Varma,Sengupta,Mavi".split(",");
const OS = "Fraser,Holt,Ellison,Hughes,Banfield,Mercer,Whitlock,Dunne,Ashcroft,Pryce,Colby,Renshaw,Tilley,Garrick,Neville,Lomax,Barrow,Kerrigan,Sutton,Hobbs-Lane,Radford,Milburn,Cartwright,Dempsey,Wickham,Thorne,Overbury,Pascoe,Rigby,Finch-Hale,Langley,Stokoe,Bramall,Hurst,Eckley,Mabey,Quill,Tranter".split(",");

const LG: Row[] = [
  ["mum", "Mumbai Mariners", "MUM", 90, "fade", "#0a56b8", "#062a63", "#e9c46a", "#f6dc93", "#0a56b8", "#062a63", "s", "dpl"],
  ["che", "Chennai Lions", "CHE", 90, "sash", "#fcd01e", "#1a5fb4", "#e4572e", "#123a7a", "#fcd01e", "#fcd01e", "s", "dpl"],
  ["blr", "Bengaluru Blazers", "BLR", 89, "halves", "#c9152b", "#14100f", "#d9a441", "#f3cf7d", "#14100f", "#c9152b", "s", "dpl"],
  ["kol", "Kolkata Tuskers", "KOL", 88, "shoulders", "#41207a", "#25104d", "#e8b530", "#f5cd5a", "#41207a", "#41207a", "s", "dpl"],
  ["del", "Delhi Dynamos", "DEL", 86, "bolt", "#1a4fbf", "#d5202f", "#ff4a50", "#ffffff", "#12367f", "#1a4fbf", "s", "dpl"],
  ["jai", "Jaipur Royals", "JAI", 86, "fade", "#f0569b", "#1f2c86", "#1f2c86", "#ffffff", "#1f2c86", "#f0569b", "s", "dpl"],
  ["hyd", "Hyderabad Hawks", "HYD", 87, "rays", "#ff6a13", "#141414", "#141414", "#1a1210", "#141414", "#ff6a13", "s", "dpl"],
  ["pun", "Punjab Warriors", "PUN", 85, "chevron", "#d71a2c", "#c9ccd2", "#e9ecef", "#ffffff", "#c9ccd2", "#d71a2c", "s", "dpl"],

  ["syt", "Sydney Tides", "SYT", 87, "hoops", "#ef3aa0", "#b0156c", "#ffffff", "#ffffff", "#ef3aa0", "#b0156c", "w", "sbl"],
  ["syb", "Sydney Bolts", "SYB", 86, "bolt", "#74d02c", "#103a1e", "#103a1e", "#0c2c17", "#74d02c", "#103a1e", "w", "sbl"],
  ["mlb", "Melbourne Comets", "MLB", 88, "rays", "#0a8a4b", "#054628", "#c9f05a", "#ffffff", "#0a8a4b", "#054628", "w", "sbl"],
  ["mlr", "Melbourne Rebels", "MLR", 84, "sash", "#d31f2d", "#1a1a1d", "#1a1a1d", "#ffffff", "#d31f2d", "#1a1a1d", "w", "sbl"],
  ["per", "Perth Embers", "PER", 90, "fade", "#ff7a1c", "#7a2404", "#231a16", "#ffffff", "#231a16", "#ff7a1c", "w", "sbl"],
  ["bri", "Brisbane Burn", "BRI", 87, "halves", "#16b4b0", "#0b5f74", "#ffd24a", "#ffffff", "#0b5f74", "#16b4b0", "w", "sbl"],
  ["ade", "Adelaide Arrows", "ADE", 85, "chevron", "#2f9be8", "#0d3c78", "#ffffff", "#ffffff", "#2f9be8", "#0d3c78", "w", "sbl"],
  ["hob", "Hobart Gales", "HOB", 86, "shoulders", "#6d2fa3", "#3e1564", "#c9a2f0", "#ffffff", "#6d2fa3", "#3e1564", "w", "sbl"],

  ["sur", "Surrey Crowns", "SUR", 90, "sash", "#5a3420", "#2f1a0f", "#d9c08c", "#f5e4bd", "#5a3420", "#5a3420", "wwd", "alb"],
  ["yor", "Yorkshire Rose", "YOR", 87, "halves", "#8fd1ef", "#12264f", "#f6d64b", "#12264f", "#12264f", "#12264f", "wws", "alb"],
  ["lan", "Lancashire Forge", "LAN", 88, "hoops", "#c81f35", "#8b1022", "#f2e3c4", "#ffffff", "#c81f35", "#8b1022", "wwd", "alb"],
  ["not", "Nottingham Archers", "NOT", 86, "pins", "#0f5e3a", "#e0b93b", "#e0b93b", "#ffe28a", "#0f5e3a", "#0f5e3a", "w", "alb"],
  ["bir", "Birmingham Bears", "BIR", 88, "bolt", "#16307a", "#f0b71f", "#f0b71f", "#ffd45c", "#16307a", "#16307a", "wsd", "alb"],
  ["lon", "London Spires", "LON", 86, "rays", "#27303a", "#0f1418", "#e65a4f", "#ffffff", "#27303a", "#e65a4f", "wd", "alb"],
  ["ham", "Hampshire Hounds", "HAM", 87, "shoulders", "#1c2447", "#d6a93a", "#d6a93a", "#ffffff", "#1c2447", "#1c2447", "w", "alb"],
  ["sus", "Sussex Swifts", "SUS", 84, "fade", "#0aa0c4", "#0b3155", "#ffffff", "#ffffff", "#0b3155", "#0aa0c4", "wwd", "alb"],
];

function leagueNames(id: string, comp: string) {
  const h = hash(id);
  const init = "ABDEGHJKLMNPRSTV";
  const main = comp === "dpl" ? IN : OS;
  const other = comp === "dpl" ? OS : IN;
  const teamIdx = LG.filter((r) => r[12] === comp).findIndex((r) => r[0] === id);
  return Array.from({ length: 11 }, (_, i) => {
    const overseas = i === 3 || i === 7 || i === 10;
    const pool = overseas ? other : main;
    const nm = pool[(teamIdx * 9 + i * (overseas ? 5 : 1) + (overseas ? h % 7 : 0)) % pool.length];
    return `${init[(h >>> i) % init.length]}. ${nm}`;
  });
}

const make = (r: Row, comp: CompId): Team => ({
  id: r[0],
  name: r[1],
  short: r[2],
  rating: r[3],
  comp,
  kit: { pattern: r[4], base: r[5], alt: r[6], trim: r[7], text: r[8], pants: r[9], cap: r[10] },
  players: squad(r[0], r[3], comp === "intl" ? r[12].split(",") : leagueNames(r[0], comp), r[11]),
});

export const TEAMS: Team[] = [...INTL.map((r) => make(r, "intl")), ...LG.map((r) => make(r, r[12] as CompId))];
export const teamById = (id: string) => TEAMS.find((t) => t.id === id)!;
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const far = (a: string, b: string) => { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
/** Opposition strip, switched to a change kit when it would clash with the batting side */
export function awayKit(k: Kit, vs: Kit): Kit {
  if (far(k.base, vs.base) > 110) return k;
  const base = [k.alt, k.trim, "#e9e4d4"].find((c) => far(c, vs.base) > 130 && far(c, k.base) > 60) ?? "#e9e4d4";
  return { ...k, base, alt: k.base, text: far(base, "#ffffff") < 200 ? "#14241c" : "#ffffff", trim: k.base, pants: base, cap: k.base };
}
export const teamsIn = (c: CompId) => TEAMS.filter((t) => t.comp === c);

export interface Venue {
  id: string;
  name: string;
  city: string;
  time: "day" | "dusk" | "night" | "overcast";
  radius: number;
  bounce: number; // multiplier
  turn: number;
  swing: number;
  roof: string;
  seat: string;
  tiers: 1 | 2;
  back: "city" | "mountain" | "trees" | "palms";
  note: string;
}
export const VENUES: Venue[] = [
  { id: "mumbai", name: "Marine Drive Stadium", city: "Mumbai", time: "night", radius: 70, bounce: 1, turn: 1, swing: 1, roof: "#e8ecef", seat: "#4a6f8f", tiers: 2, back: "city", note: "Flat deck, short boundaries" },
  { id: "kolkata", name: "Hooghly Gardens", city: "Kolkata", time: "night", radius: 72, bounce: 0.95, turn: 1.35, swing: 1, roof: "#d9c9a0", seat: "#6b3fa0", tiers: 2, back: "city", note: "Grips and turns" },
  { id: "bengaluru", name: "Garden City Ground", city: "Bengaluru", time: "dusk", radius: 66, bounce: 1.05, turn: 0.9, swing: 0.9, roof: "#c9ced2", seat: "#b0303a", tiers: 1, back: "trees", note: "Tiny ground, sixes everywhere" },
  { id: "melbourne", name: "Yarra Colosseum", city: "Melbourne", time: "dusk", radius: 82, bounce: 1.1, turn: 0.9, swing: 1, roof: "#eef1f2", seat: "#3b6a8f", tiers: 2, back: "city", note: "Huge boundaries, true bounce" },
  { id: "perth", name: "Swan River Oval", city: "Perth", time: "day", radius: 80, bounce: 1.25, turn: 0.7, swing: 1.1, roof: "#b87333", seat: "#d96a24", tiers: 2, back: "trees", note: "Fastest pitch in the game" },
  { id: "sydney", name: "Harbour Ground", city: "Sydney", time: "night", radius: 75, bounce: 1, turn: 1.25, swing: 0.9, roof: "#3f7a5c", seat: "#3b8a6a", tiers: 1, back: "city", note: "Helps the spinners" },
  { id: "london", name: "St John's Ground", city: "London", time: "overcast", radius: 74, bounce: 1, turn: 0.85, swing: 1.6, roof: "#f3f3ee", seat: "#e9e7df", tiers: 1, back: "trees", note: "Cloud cover, big swing" },
  { id: "leeds", name: "Kirkstall Lane", city: "Leeds", time: "overcast", radius: 72, bounce: 1.05, turn: 0.8, swing: 1.8, roof: "#7f8a92", seat: "#2f6fa8", tiers: 1, back: "trees", note: "It hoops all day" },
  { id: "birmingham", name: "Bullring Park", city: "Birmingham", time: "day", radius: 71, bounce: 1, turn: 0.9, swing: 1.3, roof: "#3e4c78", seat: "#d3a127", tiers: 1, back: "city", note: "Rowdiest stand in England" },
  { id: "capetown", name: "Tablerock Oval", city: "Cape Town", time: "day", radius: 72, bounce: 1.15, turn: 0.85, swing: 1.3, roof: "#a7443a", seat: "#3e7a4f", tiers: 1, back: "mountain", note: "Mountain breeze, seam movement" },
  { id: "lahore", name: "Ravi Stadium", city: "Lahore", time: "dusk", radius: 76, bounce: 0.95, turn: 1.1, swing: 1.1, roof: "#a4553c", seat: "#2f8a52", tiers: 2, back: "trees", note: "Reverse swing late on" },
  { id: "barbados", name: "Bridgetown Cove", city: "Barbados", time: "day", radius: 73, bounce: 1.1, turn: 1, swing: 1, roof: "#f2f2ee", seat: "#e0a92b", tiers: 1, back: "palms", note: "Steel drums and sea wind" },
  { id: "dubai", name: "Ring of Fire Arena", city: "Dubai", time: "night", radius: 78, bounce: 0.9, turn: 1.2, swing: 0.9, roof: "#f0f0ea", seat: "#c98a2b", tiers: 2, back: "city", note: "Slow and low" },
];
export const venueById = (id: string) => VENUES.find((v) => v.id === id)!;

export interface BatSpec {
  id: string;
  name: string;
  line: string;
  wood: string;
  sticker: string;
  accent: string;
  grip: string;
  power: number;
  sweet: number;
  need: { stat: "runs" | "sixes" | "wins"; n: number };
}
export const BATS: BatSpec[] = [
  { id: "academy", name: "Academy", line: "Honest willow. Does the job.", wood: "#d9b27c", sticker: "#b3202c", accent: "#f3f0e4", grip: "#22262a", power: 1, sweet: 1, need: { stat: "runs", n: 0 } },
  { id: "monsoon", name: "Monsoon", line: "Wide sweet spot for touch players.", wood: "#e0bf8d", sticker: "#137a8c", accent: "#c8f0ea", grip: "#137a8c", power: 0.99, sweet: 1.12, need: { stat: "runs", n: 100 } },
  { id: "anvil", name: "Anvil", line: "Heavy. Clears the rope or nothing.", wood: "#c9a06a", sticker: "#1b1d20", accent: "#f2b632", grip: "#f2b632", power: 1.09, sweet: 0.92, need: { stat: "sixes", n: 20 } },
  { id: "kingfisher", name: "Kingfisher", line: "Balanced and quick through the line.", wood: "#e6c795", sticker: "#1e5bd0", accent: "#ff8a1f", grip: "#ff8a1f", power: 1.04, sweet: 1.06, need: { stat: "runs", n: 500 } },
  { id: "blackout", name: "Blackout", line: "Charred face. Umpires look away.", wood: "#2c2623", sticker: "#e5383b", accent: "#ffffff", grip: "#e5383b", power: 1.1, sweet: 1.0, need: { stat: "wins", n: 10 } },
  { id: "goat", name: "The G.O.A.T.", line: "Gold willow. You earned it.", wood: "#e8b93e", sticker: "#fff6d8", accent: "#8a5a00", grip: "#fff6d8", power: 1.12, sweet: 1.12, need: { stat: "runs", n: 2000 } },
];
export const batById = (id: string) => BATS.find((b) => b.id === id) ?? BATS[0];
