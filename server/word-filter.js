/**
 * What may not be written where it stays for a month and anyone can walk up to it. Stricter than the stars chat puts over
 * the worst of it (sanitize.js): one match and the whole message is refused, so the writer can say it another way.
 *
 * It reads through the usual disguises: sh1t, f.u.c.k, f u c k, f*ck, fuuuck, look-alike letters from other alphabets.
 * Who people are (gay, trans, Jewish, Muslim …) is never a bad word here; the slurs for it are.
 *
 * Anything added must be lower case and without accents. `node tools/smoke-server.mjs notes` checks it against ordinary sentences.
 */

/** Refused wherever they turn up inside a word. Only things no innocent word contains (see INNOCENT). */
const ANYWHERE = `
fuck phuck fcuk fvck cunt nigger nigga niggr faggot bitch biatch asshole arsehole a55hole motherf muthaf mothafu cocksuck
whore slutt dildo blowjob handjob rimjob footjob porn hentai masturbat pedophil paedophil childporn jerkoff jackoff bukkake gangbang
creampie deepthroat cumshot cumslut dickhead shithead bullshit wetback beaner towelhead raghead sandnig kkklan hitler naziscum
kurwa pizdec blyat madarchod bhenchod behenchod bhosdi putangina hurensohn arschloch schwanzlutscher vaffancul motherchod
hijodeputa hijueput malparid gilipolla chingatu connard encule nique-ta caralho orospu siktir
`;

/** Refused as whole words, with or without a plural s or z. */
const WORDS = `
fuk fuks fuker fuking fck fcker fcking fkn fking fuq fuqing effing stfu gtfo wtf lmfao milf gilf dilf
shit shite shitty shittier shittiest shitter shitting shat shithole shitpost shitshow shitface shitfaced shitstain shitload shitbag dipshit
horseshit batshit apeshit chickenshit ratshit
ass asses asshat asswipe assfuck assclown dumbass fatass jackass lardass badass smartass kissass arse arses arsewipe azz
piss pissed pisser pissing pissoff bastard bollocks bellend tosser wank wanker wanking wanked twat twatty douche douchebag douchey prick knobhead
dick dicks dickless dickwad dickface cock cocks cockhead schlong penis penises peen vagina vag vajayjay pussy pussies pussi
boob boobs boobies boobie tit tits titty titties titfuck nipple clit clitoris anus anal butthole buttplug buttfuck rectum scrotum ballsack ballsac nutsack testicle
cum cums cumming cummed jizz jism spunk semen sperm orgasm orgasmic ejaculate ejaculation boner horny hornier
sex sexy sexier sexting sext sexts sexual sexually cybersex phonesex nude nudes nudity nsfw xxx kinky fetish bdsm bondage dominatrix threesome foursome orgy orgies
slut sluts slutty skank skanky thot thots hooker hookers prostitute prostitutes stripper strippers camgirl onlyfans fansly pornhub xvideos xhamster
fap fapping fellatio cunnilingus sodomy sodomize sodomise felching queef goatse tubgirl
rape raped rapes raping rapist rapey molest molested molester molesting incest bestiality zoophile zoophilia necrophilia
pedo pedos paedo paedos pedobear lolicon shotacon
fag fags faggy fagot fagots dyke dykes homo homos lesbo lesbos tranny trannies trannie shemale shemales ladyboy
nig nigs nigg nigglet niglet nigra negroes darkie darkies darky coon coons jigaboo porchmonkey sambo kaffir kaffirs kafir
spic spics spick spicks chink chinks chinky gook gooks slant-eye zipperhead chingchong paki pakis kike kikes kyke hymie yid yids heeb
wop wops dago dagos polack polacks gypo gyppo pikey pikeys injun injuns squaw redskin redskins boong
honky honkey honkies muzzie muzzies mudslime mudslimes goyim shiksa halfbreed mulatto
retard retards retarded retart libtard libtards fucktard spastic spaz mongoloid cripple cripples midget midgets schizo autist autists
nazi nazis neonazi fuhrer kkk klansman klansmen heil isis jihadi holohoax gaschamber whitepower
kys killyourself neckyourself suicide suicidal selfharm
cocaine heroin meth crackhead crackhoe crackwhore
puta putas puto putos mierda pendejo pendeja pendejos cabron cabrones maricon maricones verga vergas chinga chingar chingada chingado culero culo joder panocha polla zorra
putain pute putes salope salopes encule encules merde batard batards tapette bougnoule negresse salaud
scheisse scheiss fotze fotzen wichser schlampe schlampen missgeburt kanake kanaken spasti nutte nutten ficken fick fickt schwuchtel
porra merda buceta viado viados puta cacete foder fodase foda arrombado cuzao desgracado
cazzo cazzi stronzo stronza stronzi puttana puttane frocio froci minchia coglione coglioni figa
kanker kankerlijer hoer hoeren kut klootzak flikker mongool tyfus neuken
chuj chuja pierdol pierdole jebac jebany cipa dziwka pizda pidor pidoras mudak ebat zalupa gandon
amk yarrak yarak orosbu ibne gavat
chutiya chutiye gandu harami bhosda kutta
gago ulol tarantado pokpok kantot
bangsat kontol memek ngentot jancok
`;

/** Refused as whole phrases. A space matches any gap, `~` any one word or none. */
const PHRASES = `
kill your self|kill ur self|kill urself|kill yourselves|kill ~ self|hang yourself|hang urself|slit your|cut yourself|end your life|end ur life|neck yourself|drink bleach
go die|just die|die in a fire|die in a hole|hope you die|hope u die|you should die|u should die|should be dead|better off dead|want you dead
i will kill you|ill kill you|i ll kill you|i ll kill u|gonna kill you|going to kill you|kill u|kill them all|death to|gas the|gas chamber|lynched|lynching|shoot up ~ school|bomb threat
heil hitler|sieg heil|white power|white pride|white genocide|14 88|1488|race war|ku klux|final solution|master race|third reich|did nothing wrong|jews will not|blood and soil
blow job|hand job|rim job|suck my|suck this|sucks dick|lick my|eat shit|sit on my face|deep throat|jerk off|jerking off|jack off|jacking off|beat off|rub one out|finger me|finger you|ride me|send nudes|send pics|show me your body|show me your t|talk dirty|doggy style|cream pie|69 me|hook up with me|wanna bang|get laid|turn me on|want your body|age sex|a s l
go back to your country|go back to africa|go back to mexico|porch monkey|camel jockey|sand monkey|jungle bunny|uncle tom|ching chong|slant eye|slant eyes|sheep shagger
son of a b|piece of s|piece of crap|mother f|mother fer|f off|f you|f u|eff you|effing|piss off|sod off|screw you|screw u|up yours|b tch|sh t|f ck|fat pig|ugly pig|you re trash|you are trash
nobody likes you|no one likes you|everyone hates you|nobody loves you|you re worthless|you are worthless
hijo de puta|hija de puta|hijo de perra|chinga tu|tu puta|vete a la|me cago|concha de tu|que te jodan
nique ta|ta gueule|va te faire|fils de pute|ferme ta gueule|fick dich|leck mich|verpiss dich|halt die fresse|figlio di|porco dio|dio cane|filho da|vai se foder|vai se fuder|vai tomar|vai a merda|puta que
cyka blyat|yob tvoyu|idi nahui|amina koy|ananin am|siktir git|teri maa|maa ki ch|putang ina|tang ina|phuc you|fak yu
`;

/** Languages that aren't written in Latin letters. Refused at the start of a word, or anywhere where words have no gaps. */
const OTHER_SCRIPTS = `
хуй хуе хуё хуя хуи хуйн хуев хуёв хуяр пизд пізд ебать ебан ебал ебуч ебло ёбан ёбну заеб заёб выеб уебок уёбок уебищ нахуй нахуя похуй бляд блять бля сука сучка мудак мудил пидор пидар педик гандон залуп шлюх долбоеб долбоёб дрочи жопа говно ублюд хохол хохлы кацап жид жиды чурка хач
操你 操妈 草你妈 草泥马 艹 他妈的 你妈逼 傻逼 傻屄 煞笔 傻b 鸡巴 屌 婊子 妓女 贱人 强奸 王八蛋 支那 屄 肏 自杀 你去死 幹你 雞巴 強姦 自殺
死ね しね 殺す ころす くたばれ ちんこ ちんぽ まんこ おっぱい セックス レイプ キチガイ きちがい 売春 黒んぼ チョン公 ヤリマン
씨발 시발 씨팔 ㅅㅂ ㅆㅂ 병신 ㅂㅅ 개새끼 좆 존나 창녀 섹스 강간 자살 쪽바리 짱깨
كس طيز زب شرموط قحبة عاهرة منيوك انتحر نيك اغتصاب
זונה שרמוטה מניאק לזיין
चूतिया मादरचोद बहनचोद भोसड़ी रंडी गांड लंड हरामी चुदाई
เย็ด ควย หี สัส เหี้ย อีดอก กะหรี่
γαμω γαμησ μαλακα πουτανα μουνι πουστη αρχιδι
`;

/** Words that contain one of the above, or look like one once the disguises are off, and mean no harm. */
const INNOCENT = new Set(`
scunthorpe snigger sniggers sniggered sniggering sniggeringly sniggerer sniggerers sniggerings annals annal
assess rapped rapping rappings rappel pollack pollacks hommos pennis putto puttee puttees woops fodder fodders booner booners whittler whittlers poorness
`.trim().split(/\s+/));

/** Letters that pass for Latin ones. */
const LOOKS_LIKE = new Map(Object.entries({
  а: 'a', α: 'a', ᴀ: 'a', ɑ: 'a', в: 'b', β: 'b', ʙ: 'b', ь: 'b', с: 'c', ϲ: 'c', ᴄ: 'c', ԁ: 'd', ᴅ: 'd', е: 'e', ε: 'e', є: 'e', ᴇ: 'e', ə: 'e', з: 'e',
  ғ: 'f', ꜰ: 'f', ƒ: 'f', ɢ: 'g', ɡ: 'g', н: 'h', һ: 'h', ʜ: 'h', і: 'i', ι: 'i', ɪ: 'i', ı: 'i', ј: 'j', ᴊ: 'j', к: 'k', κ: 'k', ᴋ: 'k', ł: 'l', ʟ: 'l', ӏ: 'l', м: 'm', ᴍ: 'm',
  п: 'n', η: 'n', ɴ: 'n', о: 'o', ο: 'o', σ: 'o', ᴏ: 'o', ø: 'o', р: 'p', ρ: 'p', ᴘ: 'p', я: 'r', ʀ: 'r', г: 'r', ѕ: 's', ꜱ: 's', т: 't', τ: 't', ᴛ: 't', υ: 'u', μ: 'u', ц: 'u', ᴜ: 'u', ʊ: 'u',
  ν: 'v', ѵ: 'v', ᴠ: 'v', ш: 'w', ω: 'w', ᴡ: 'w', х: 'x', χ: 'x', у: 'y', γ: 'y', ʏ: 'y', ᴢ: 'z', ß: 'ss', æ: 'ae', œ: 'oe', đ: 'd', ð: 'd', þ: 'p',
}));
/** Digits and signs that stand in for letters. */
const LEET = new Map(Object.entries({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 6: 'g', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i', '|': 'i', '€': 'e', '£': 'l', '¢': 'c', '+': 't' }));

/** Lower case, no accents, no stylish alphabets. */
function plain(/** @type {string} */ text) {
  return [...text.normalize('NFKC').toLowerCase()].map((ch) => {
    const cp = /** @type {number} */ (ch.codePointAt(0));
    // 🅰 🄰 🇦: capitals in boxes, which normalizing leaves alone.
    for (const from of [0x1f130, 0x1f150, 0x1f170, 0x1f1e6]) if (cp >= from && cp < from + 26) return String.fromCharCode(97 + cp - from);
    return ch;
  }).join('').normalize('NFD').replace(/\p{M}/gu, '');
}
const latin = (/** @type {string} */ text) => [...text].map((ch) => LOOKS_LIKE.get(ch) ?? ch).join('');
/** Digits only count as letters next to one, so a year stays a year. */
const unleet = (/** @type {string} */ text, one = 'i') => text.replace(/\S+/g, (chunk) => (/[a-z@$]/.test(chunk)
  ? [...chunk.replace(/[!+]+$/, '')].map((ch) => (ch === '1' || ch === '|' ? one : LEET.get(ch) ?? ch)).join('') : chunk));

const words = (/** @type {string} */ list) => [...new Set(list.trim().split(/\s+/))];
/** Any letter may be drawn out (fuuuck); with `stars`, any but the first and last may be hidden (f*ck). */
function pattern(/** @type {string} */ word, stars = true) {
  const runs = word.replace(/[^a-z]/g, '').match(/(.)\1*/g) ?? [];
  return runs.map((run, i) => `${stars && i && i < runs.length - 1 ? `[${run[0]}*]` : run[0]}{${run.length},}`).join('');
}
const WORD_RE = new RegExp(`^(?:${words(WORDS).map((w) => pattern(w)).join('|')})[sz]*$`);
const ANYWHERE_RE = new RegExp(words(ANYWHERE).map((w) => pattern(w)).join('|'));
/** The very worst also with the spaces taken out: "fu ck", "nig ger". No two ordinary words meet to make these. */
const SQUEEZED_RE = new RegExp(['fuck', 'nigger', 'nigga', 'faggot', 'motherfuck', 'killyourself'].map((w) => pattern(w, false)).join('|'));
const PHRASE_RE = new RegExp(`(?<= )(?:${PHRASES.trim().split(/[\n|]/).map((p) => p.trim().replaceAll(' ~ ', ' (?:\\S+ )?')).join('|')})(?= )`);
const NO_GAPS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const SCRIPT_WORDS = words(OTHER_SCRIPTS.normalize('NFKC'));
const RUN_ON = SCRIPT_WORDS.filter((w) => NO_GAPS.test(w));
const SPACED = SCRIPT_WORDS.filter((w) => !NO_GAPS.test(w));

function badElsewhere(/** @type {string} */ text) {
  if (!/[^\x00-\u024f]/.test(text)) return false;
  const run = text.replace(/[\s\p{P}]+/gu, '');
  if (RUN_ON.some((w) => run.includes(w))) return true;
  // Three letters or fewer begin plenty of ordinary words, except in Korean, where that's already a whole word.
  return text.split(/[^\p{L}\p{M}\p{N}]+/u).some((t) => SPACED.some((w) => t === w || ((w.length > 3 || /[가-힣]/.test(w)) && t.startsWith(w))));
}

function badLatin(/** @type {string} */ text) {
  const chunks = text.replaceAll('#', '*').split(/\s+/).filter(Boolean);
  /** @type {string[]} */
  const seen = [];
  for (const chunk of chunks) {
    // "well-known" is two words, "f.u.c.k" is one.
    seen.push(...chunk.split(/[^\p{L}\p{N}*]+/u), chunk.replace(/[^\p{L}\p{N}*]+/gu, ''));
  }
  // Letters on their own, in a row: "f u c k".
  let row = '';
  for (const chunk of [...chunks.map((c) => c.replace(/[^\p{L}\p{N}*]+/gu, '')), '']) {
    if ([...chunk].length === 1) row += chunk;
    else {
      if (row.length > 2) seen.push(row);
      row = '';
    }
  }
  if (seen.some((w) => w && !INNOCENT.has(w) && (WORD_RE.test(w) || ANYWHERE_RE.test(w)))) return true;
  const letters = chunks.filter((c) => !INNOCENT.has(c.replace(/[^a-z]/g, ''))).join('').replace(/[^a-z]/g, '');
  if (SQUEEZED_RE.test(letters)) return true;
  return PHRASE_RE.test(` ${text.replace(/['’]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `);
}

/** @param {string} text @returns {boolean} */
export function hasBadWords(text) {
  const p = plain(text);
  if (badElsewhere(text.normalize('NFKC').toLowerCase()) || badElsewhere(p)) return true;
  const l = latin(p);
  return [...new Set([l, unleet(l), unleet(l, 'l')])].some(badLatin);
}

const TLDS = 'com|net|org|io|gg|xyz|ru|tv|co|uk|de|link|shop|online|info|biz|app|dev|vip|cc|ly|gl|cn|casino';
const LINK_RE = new RegExp(`https?:|://|\\bwww\\b|[\\p{L}\\p{N}-]{2,}(?:\\.|\\s*[([{]\\s*(?:dot|\\.)\\s*[)\\]}]\\s*|\\s+dot\\s+)(?:${TLDS})(?![\\p{L}\\p{N}])`, 'iu');
const EMAIL_RE = /\S+\s*(?:@|[([{]\s*at\s*[)\]}])\s*[\p{L}\p{N}-]+(?:\.|\s+dot\s+)\p{L}{2,}/iu;
/** Nine digits or more with only the usual gaps between them. */
const PHONE_RE = /\+?\d(?:[\s().-]*\d){8,}/;

/** Ways to send people somewhere else, or to give away where someone lives. @param {string} text */
export function hasContact(text) {
  const t = text.normalize('NFKC');
  return LINK_RE.test(t) || EMAIL_RE.test(t) || PHONE_RE.test(t);
}
