export interface Member {
  id: string;
  name: string;
  /** The member's name on Zalo: the bot also finds the member by it (fund payments, questions). */
  zaloName?: string;
  /** Likes to play in goal: team splits put one such player in each team, in the goalkeeper slot. */
  keeper?: boolean;
  /** Zalo user id, set when the member links themselves with the bot ("lk zalo" / "tôi là Kane"). */
  zaloId?: string;
  /** The admin approved this Zalo link on the website: the member can log in with a code sent to the bot. */
  zaloVerified?: boolean;
  /** Fun titles voted by the team; the one with most votes is the member's current title. */
  titles?: { text: string; votes: string[] }[];
  /** Peer rank votes, as the server tells them: how many, the average (from 3 votes on) and my own. */
  rank?: Record<string, { n: number; avg?: number; mine?: number } | undefined>;
  /** Shirt number 0-99, null when not set. */
  number: number | null;
  /** 1 (D) to 5 (S). */
  tier: number;
  /** Goals before per-match stats existed (a base); the total adds the goals entered per match, see totalsOf. */
  goals: number;
  /** Assists base, same idea as goals; missing on older saves = 0. */
  assists?: number;
  /** https image URL or an uploaded photo (/api/soccer-avatar?...); initials when empty. */
  avatar: string;
  /** Favourite football club id (see clubs.ts); its crest shows faded behind the avatar. */
  club?: string;
  /** With club === 'custom': the member's own club (name + logo URL or uploaded logo). */
  clubName?: string;
  clubLogo?: string;
  /** With club === 'custom': #rrggbb colour that themes the player card. */
  clubColor?: string;
  /** Avatar frame: circle (default), rounded, square or hex. */
  avatarShape?: string;
  /** Look of the player figure on the "Nhân vật" card; absent = a stable automatic look. */
  character?: CharacterLook;
}

/** The logged-in member (from the session cookie). */
export interface Me {
  id: string;
  name: string;
  number: number | null;
  avatar: string;
}

export interface CharacterLook {
  /** #rrggbb */
  skin: string;
  /** Hairstyle 0-42 (see character.ts). */
  hair: number;
  /** #rrggbb */
  hairColor: string;
  /** Face 0-13. */
  face: number;
  /** Eye (iris) colour #rrggbb; absent on older saves. */
  eyeColor: string;
  /** Glasses: 0 none, 1 round, 2 rectangular, 3 sunglasses. */
  glasses: number;
  /** Jersey design 0-8 (see JERSEY_STYLES in character.ts); absent = 8 (modern). */
  jersey?: number;
  /** Kit colours #rrggbb; '' / absent = derived from the club colour. */
  primary?: string;
  secondary?: string;
  accent?: string;
  /** Collar 0 V, 1 round, 2 polo; absent = 0. */
  collar?: number;
  /** Sleeve trim 0 none, 1 band, 2 double band; absent = 1. */
  sleeve?: number;
  /** Shorts, socks and boots colours; '' / absent = derived. */
  shorts?: string;
  socks?: string;
  boots?: string;
  /** Accessories: captain armband 0/1, wristband colour ('' = none), gloves 0 none, 1 goalkeeper, 2 football. */
  armband?: number;
  wristband?: string;
  gloves?: number;
  /** Stage of the 3D player, saved per member: base (led | grass | plain) and background (stadium | studio | pitch | night | locker | none). Absent = led / stadium. */
  platform?: string;
  /** Pose of the 3D player (id in POSES, character.ts); absent = ballControl. */
  pose?: string;
  env?: string;
  /** Tattoo: 0 none, 1-5 (see character.ts). The kit colour and badge come from the favourite club. */
  tattoo: number;
}

export interface Expense {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  note: string;
  amount: number;
  /** Set when the expense was taken from a match's costs (stops it being deducted twice). */
  matchId?: string;
}

/** One payment a member made into the fund. */
export interface Deposit {
  id: string;
  memberId: string;
  /** VND */
  amount: number;
  /** "YYYY-MM" (Vietnam time) the payment belongs to. */
  month: string;
  /** ISO time of the payment. Absent for payments imported from the old fund rounds (only the month is known). */
  at?: string;
  note?: string;
}

/** A member said (on Zalo) that they paid; it counts once the admin confirms. */
export interface PendingPayment {
  id: string;
  memberId: string;
  amount: number;
  month: string;
  at?: string;
}

export interface Match {
  id: string;
  /** Local date-time string, e.g. 2026-11-20T19:30 */
  date: string;
  location: string;
  /** Street address of the pitch (set when it was picked from the venue list). */
  address?: string;
  /** Google Maps link of the pitch (https). */
  mapUrl?: string;
  /** Id of the venue it was picked from (a preset or one of state.venues). */
  venueId?: string;
  note: string;
  score: string;
  /** Member ids per team (empty until teams are saved). */
  teams: string[][];
  /** Members who actually played. When absent, everyone placed in a team counts. */
  attendees?: string[];
  /** Goals (g) and assists (a) per member id in this match; members not listed scored/assisted nothing. */
  stats?: Record<string, { g: number; a: number }>;
  /** Goals reported through the Zalo bot: when, who scored/assisted, and who sent the report. */
  goalLog?: { at: string; scorer?: string; og?: boolean; assist?: string; by: string; note?: string }[];
  /** Member id of the man of the match (MVP). */
  mvp?: string;
  /** Votes cast through the bot's /mvp: voter member id -> voted member id. */
  mvpVotes?: Record<string, string>;
  /** Team (1 or 2) that wears the pitch bibs, drawn by the bot's /rollpit. */
  pitchTeam?: number;
  /** Costs of this session (pitch, water...); split evenly between the attendees. */
  costs?: MatchCost[];
}

export interface MatchCost {
  id: string;
  note: string;
  amount: number;
}

export interface SoccerState {
  version: number;
  updatedAt: string | null;
  members: Member[];
  /** Every payment into the shared fund, by member. */
  deposits: Deposit[];
  /** Zalo payment reports waiting for the admin. */
  pending: PendingPayment[];
  /** Group expenses taken from the fund. */
  expenses: Expense[];
  /** Default monthly fee, in VND. */
  fundFee: number;
  /** Pitches the group added itself (the built-in ones live in venues.ts). */
  venues: Venue[];
  /** YouTube links of the sessions, saved by day. */
  videos: VideoItem[];
  matches: Match[];
  /** Look of the lineup picture (web poster + Zalo bot): background id ('' = plain green) and a club id per team ('' = none). */
  poster?: PosterStyle;
}

export interface PosterStyle { bg: string; logo1: string; logo2: string }

export interface Venue {
  id: string;
  name: string;
  address: string;
  /** Google Maps link (https). */
  mapUrl: string;
  /** Photos of the pitch: uploaded (/api/soccer-avatar?id=venue-...) or https URLs. Up to 4. */
  images?: string[];
  /** Route map to the pitch (uploaded photo, https URL or a bundled /images/venues map). */
  roadmap?: string;
}

export interface VideoItem {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** The match these clips belong to. Its date and pitch are shown live; title/date/venue are only a fallback copy. */
  matchId?: string;
  /** Venue it was played at (id of a preset or custom venue) and its name at the time. */
  venueId?: string;
  venueName?: string;
  /** https YouTube links. */
  links: string[];
}

/** Goals of one match published by goal-tracker (see parseSheet in api/_lib/soccerStore.js). Times are seconds of
 *  match time; on video k the same moment is at match time + videos[k].offset. */
export interface HighlightSheet {
  version: 1;
  publishedAt: string;
  /** youtubeNote: this video's goal timestamps as text, ready to post on YouTube (description or comment). */
  videos: { youtubeId: string; offset: number; duration: number; youtubeNote?: string }[];
  duration: number;
  teams: { A: string; B: string };
  score: { A: number; B: number };
  /** In order of start; score is the score after this goal, "A-B". */
  goals: { n: number; team: 'A' | 'B'; start: number; end: number; score: string }[];
}
