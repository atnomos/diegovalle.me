// Which usernames are refused. Catches the usual tricks: digits for letters (sh1t), separators (s_h_i_t), stretched letters (shiiit).
// ANY is refused anywhere in a name. WHOLE is refused only as a word by itself, because it also sits inside innocent words (grape, peacock).
const ANY = "fuck phuck shit cunt kunt bitch whore slut pussy asshole nigger nigga faggot tranny retard wetback beaner penis vagina porn dildo blowjob handjob jizz orgasm masturbat ejaculat hentai molest pedophil rapist nazi hitler killyourself bastard bollock pendejo maricon mierda cabron chinga".split(" ");
const WHOLE = "ass arse cum tit tits boob boobs dick cock rape raped nig negro fag fags kike spic chink gook coon dyke paki heil kkk kys sex sexy anal anus semen twat wank wanker fuk fck fuc pedo puta puto verga culo joto".split(" ");
const FINE = /yoshit|ashita|scunthorpe|therapist|snigger|ignazi/g;
const LIKE = { a: "a4", b: "b8", e: "e3", g: "g96", i: "i1l", l: "l1", o: "o0", s: "s5z", t: "t7", u: "uv" };
const spell = w => [...w].map(c => `[${LIKE[c] || c}]+`).join("[_-]*");
const BAD = new RegExp(`${ANY.map(spell).join("|")}|(?<![a-z])(?:${WHOLE.map(spell).join("|")})(?![a-z])|1488`);
export const badName = name => BAD.test(String(name).replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(FINE, "_"));
