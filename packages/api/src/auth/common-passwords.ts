/** The passwords of eight characters or more that guessers try first, lowercase, with the usual ones of
 *  the languages the game is played in. */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  `
  12345678 123456789 1234567890 12345678910 123123123 123321123 12344321 87654321 987654321 0987654321
  147258369 11223344 1122334455 112233445566 12121212 13131313 10203040 01234567 0123456789 31415926
  123456ab 123456qwe 123456abc 1234qwer 123qweasd 123qwe123 123abc123 1q2w3e4r 1q2w3e4r5t 1q2w3e4r5t6y
  1qaz2wsx 1qaz2wsx3edc 1qazxsw2 zaq12wsx zaq1xsw2 zaq1@wsx !qaz2wsx qazwsxedc qazwsx123 q1w2e3r4 q1w2e3r4t5
  qwertyui qwertyuiop qwerty12 qwerty123 qwerty1234 qwerty12345 qwerty123456 qwer1234 qweasdzxc qwertz123
  azertyuiop asdfghjk asdfghjkl asdf1234 asd123asd zxcvbnm1 zxcvbnm123 zxcvbnm, abcd1234 abc12345 abcdefgh
  abcdefg1 abc123456 a1b2c3d4 a1234567 a12345678 a123456789 aa123456 aa12345678 1234abcd test1234 testtest
  password password1 password12 password123 password1234 password! p@ssw0rd p@ssword passw0rd pa$$w0rd
  passwort passwort1 motdepasse contraseña parola123 geheim123 hallo123 haslo123 haslo1234 mojehaslo
  hasło123 polska123 polska12 kochanie kochanie1 misiaczek lol12345 iloveyou iloveyou1 iloveyou2 lovelove
  sunshine princess princess1 football football1 baseball basketball superman batman123 spiderman pokemon1
  starwars whatever trustno1 letmein1 letmein123 welcome1 welcome123 changeme changeme123 administrator
  admin123 admin1234 admin12345 root1234 master123 secret123 default123 computer internet samsung1 google123
  michelle jennifer jonathan daniel123 michael1 charlie1 dragon123 monkey123 shadow123 killer123 liverpool
  chelsea1 barcelona arsenal1 juventus realmadrid woaini1314 woaini520 5201314520 1314520520 woaini123
  1234567a 12345678a 123456789a 0123456789a q123456789 qq123456 qq123456789 asd123456 zxc123456 1qaz1qaz
  privet123 parol123 qwerty777 7777777a 1234567q йцукенгш йцукен123 пароль123 пароль12
  vikings1 vikings123 cultures1 cultures123 northland northland1 opennorthland
  `
    .trim()
    .split(/\s+/),
);
