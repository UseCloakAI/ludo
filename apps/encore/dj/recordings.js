// Full audio hashes from the listening pass. /song is only a cache hint.
// Keep these keyed by title and artist so set edits cannot move an audition
// onto another song. Artwork is the release thumbnail from Apple Music.
const recordings = new Map([
  ["Modjo - Lady (Hear Me Tonight)", ["fd7d8a61f615cde1fe259445b63dd65e7a81f33fd2f3d0be358d2fd92fd35e81", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/f5/25/2b/f5252b6e-0659-890b-7e9d-0e691944b95b/cover.jpg/100x100bb.jpg", "Modjo Lady original mix"]],
  ["Stardust - Music Sounds Better With You", ["17b7d0cdc9fc3bf4e8163b0ea087fd0b1c9fda907aea3fe1fff6d5969c147c5b", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/7c/e2/49/7ce24984-dcaf-bb36-6945-97fa660cb4cb/192152050467.png/100x100bb.jpg", ""]],
  ["Daft Punk - One More Time", ["0729f12b5fd0ba03727d71e6ba0c4c9cf4327724a6dfb0f7342f6e6d725adec9", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/fd/4a/77/fd4a77db-0ebc-d043-41a2-f32fa1bb0fb4/dj.qrikkdwj.jpg/100x100bb.jpg", "Daft Punk One More Time"]],
  ["Roger Sanchez - Another Chance", ["42f016067e8f03ee4a10c6f6ede82a493e26eb444f694f687604fd8e6ae03b66", "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/e4/ec/24/e4ec245b-6edb-f769-c78d-49e095989d9f/cover.jpg/100x100bb.jpg", "Roger Sanchez Another Chance"]],
  ["Spiller - Groovejet (If This Ain’t Love)", ["7ce507864452d065d0ba7dc900f110796a76a7494b3df5ad36fc4a102c071795", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/bf/64/4c/bf644c17-beae-1f73-5d4f-671fb52e33b8/826194714611.png/100x100bb.jpg", "Spiller Groovejet If This Aint Love original 2000"]],
  ["The Shapeshifters - Lola’s Theme", ["aa6c24e9969b78b4ed3c8ebac5684f79492565f046b516081a206be431068bfb", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/27/02/78/27027890-1ed0-c8f9-a989-d29e241e7fcb/826194616199.png/100x100bb.jpg", "Lolas Theme The Shapeshifters"]],
  ["Duke Dumont - Ocean Drive", ["e435414eb7af5a15c392bf4e9f953d82a70e92bc001b77ce4a178b40d7954bfd", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/ab/89/f2/ab89f220-4e4d-de4a-ca68-dba33e8332d6/15UMGIM41059.rgb.jpg/100x100bb.jpg", ""]],
  ["Route 94 - My Love", ["574422687d702c8122d61e5a4c3d1d8fbbb4dc8d88b03b94926cabf4b1b7c3b0", "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/93/ad/fc/93adfc90-1a08-fa58-e494-9f9c0ca5d1a6/cover.jpg/100x100bb.jpg", "Route 94 My Love"]],
  ["MK - 17", ["ea6d30efa824663e2267b61b4d0eb711cd2e43d0b90117fdc2ac8db5da79e029", "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/9d/7c/36/9d7c3617-bfce-dd3e-1f86-509aa37526a3/886446683140.jpg/100x100bb.jpg", ""]],
  ["Gorgon City - Ready for Your Love", ["1a1c80ae3f1be9ddcfd59bd552c42df2c5fcd756bed811aaa6e9748a0115f034", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/c5/da/ce/c5dacedb-ccdd-a4db-7d69-71207d31c253/13UAEIM36529.rgb.jpg/100x100bb.jpg", ""]],
  ["Joel Corry - Head & Heart", ["bd34cb0c40c82edbd201b6deafc158c6cbbcaa14b9c00746064febb5da45fe0a", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/cd/f2/89/cdf289a0-1e05-12fa-4d57-a03dbb62f2a6/190295193508.jpg/100x100bb.jpg", ""]],
  ["Calvin Harris - One Kiss", ["152b81ab115c2c29021c83e3856ce7a657837389a02fed3d3dfc3a634b348165", "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/91/2a/7b/912a7bdb-c2f6-b887-9392-49728fece0df/886447044360.jpg/100x100bb.jpg", ""]],
  ["Dom Dolla - Take It", ["1386b92d7f3dd63c8c719e5de3030c40d1eb840f5d166e5f70bbb3cb664fcff7", "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/4a/c5/82/4ac58201-e4b4-cc43-13c9-dfecb455c3a4/886447601143.jpg/100x100bb.jpg", "Dom Dolla Take It"]],
  ["FISHER - Losing It", ["e618d1df403065eb6da098c1ac2f8aeccb64ad8588f58ad5b7bd8f195a9ddf3d", "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/b6/d0/78/b6d078c6-5a24-063e-548e-0d28af65dab9/18UMGIM41789.rgb.jpg/100x100bb.jpg", "FISHER Losing It"]],
  ["Chris Lake - Turn Off the Lights", ["c5ef6a24ddace4db22989d54511aa49cd1fe2d0b0fe9e4e88146c584e1c8ad82", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/82/cb/22/82cb227a-e643-af08-f517-9aaa4742f7bc/cover.jpg/100x100bb.jpg", ""]],
  ["John Summit - Deep End", ["4a6bde04a3070850ae6458b3323303092aaa472db0ac22c154b34af0f0ee576b", "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/32/5b/ed/325bed1a-929b-db38-ee6b-581e53a0356f/886448738244.jpg/100x100bb.jpg", ""]],
  ["James Hype - Ferrari", ["0c1e1b5c075fee193825d7c16c5eb932b906dd46a91a20167c1efe5cb77eecc3", "https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/a9/02/ca/a902ca66-530d-d678-077c-17d9da7533ef/22UMGIM36635.rgb.jpg/100x100bb.jpg", ""]],
  ["Mau P - Drugs From Amsterdam", ["db952df823d774ea877dcef220788975f1be668cbc178cdc83951046687eb44f", "https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/bd/5a/b5/bd5ab502-88c7-b3ca-8b08-878b84df6346/22UM1IM05325.rgb.jpg/100x100bb.jpg", "Mau P Drugs From Amsterdam official audio"]],
  ["Lady Gaga - Just Dance", ["f7a5cfb378233be62c1f6770ffed8a616a7dec73612aef2e6253d64cac627bcf", "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/a6/68/28/a66828c0-3fe3-5419-374d-ad98739f3166/08UMGIM13954.rgb.jpg/100x100bb.jpg", "Lady Gaga Just Dance Colby O Donis"]],
  ["Dua Lipa - Don’t Start Now", ["b7ea8c366edecb5042468500375fbd3f485ff5592bcdfc4838967a90ac36d6e7", "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/41/ee/66/41ee66fa-f8dd-7e82-155a-3a1b360dc562/190295322175.jpg/100x100bb.jpg", ""]],
  ["Kylie Minogue - Can’t Get You Out of My Head", ["1bdcea8c32995ed897cfb540a166273e8f553eb352df0e04d6604b6951f4fbf5", "https://is1-ssl.mzstatic.com/image/thumb/Features115/v4/2d/27/f4/2d27f445-abf6-f360-f56a-683b65c9b842/dj.hhpuvuwv.jpg/100x100bb.jpg", ""]],
  ["Rihanna - We Found Love", ["a0bafc2ab023e8d8105661ccd930ec78a7e91ca32b887d8ffc6a361c74173740", "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/74/23/7b/74237b93-8346-5fe1-b1eb-938808910c5d/11UMGIM38936.rgb.jpg/100x100bb.jpg", ""]],
  ["Katy Perry - Firework", ["b1b359780b4a42d1f4150c2552db2cdba660c7f70dd34f966323760ea26b1bd6", "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/c8/d3/42/c8d342af-26d9-3ec2-c511-e1eaf860e299/13UABIM57787.rgb.jpg/100x100bb.jpg", "Katy Perry Firework"]],
  ["Lady Gaga - Rain on Me", ["974613a55516e2caf5028f5a706a8e6d121ac82ed8fac73606dcbfe4708cb562", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/5d/4d/f9/5d4df96a-e95e-2fe9-404a-5d570513762d/20UMGIM15390.rgb.jpg/100x100bb.jpg", ""]],
  ["Chic - Good Times", ["b18a3c884bd9e283819f2361f3e65da28b04b06590a703fd5acea5b41ba0f5a8", "https://is1-ssl.mzstatic.com/image/thumb/Features114/v4/49/e1/78/49e178f5-0d78-9ef5-4bc7-25a810dea995/dj.etkcfosv.jpg/100x100bb.jpg", ""]],
  ["Sister Sledge - He’s the Greatest Dancer", ["d065b3cb98012d11015cc75b7a52cf5486460e129d342b8bca17077685577d58", "https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/e1/c0/b8/e1c0b820-d12b-d595-a714-9b614c08645b/mzi.uedebbso.jpg/100x100bb.jpg", "Sister Sledge He is the Greatest Dancer original album recording"]],
  ["Michael Jackson - Rock with You", ["e214c00685a1a0744a51fc3ddef2eced3878fb80da2d92edd1823b39356647eb", "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/4a/b5/db/4ab5dbb2-ffad-43a8-c3fc-438acf52686f/MichaelJackson_OffTheWall_G0100010051319_F_001_RGB.jpeg/100x100bb.jpg", ""]],
  ["Chic - Le Freak", ["eec4f8b14dd4dc9a1704ba144febb6c426d627c6d2208176679201d196095ee1", "https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/23/5b/b2/235bb2c3-abaa-22e2-753d-afa8b1806dfe/603497853588.jpg/100x100bb.jpg", ""]],
  ["Donna Summer - Hot Stuff", ["a7d60089458c1bc185d8beae99c0dfbfc2f48135a2164284335993801b7fabf2", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/10/07/f5/1007f5f4-71b2-6ba1-65e0-52e75b450980/602567826309_Cover.jpg/100x100bb.jpg", "Hot Stuff Donna Summer Bad Girls"]],
  ["Earth, Wind & Fire - September", ["dc415725d77c68ecd06f7183ff80a40b41613ad7a2979e8ef951ef9e207ee5fd", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/5c/8e/19/5c8e191d-b458-fc29-54ef-bd9367835044/886447618547.jpg/100x100bb.jpg", ""]],
  ["Dr. Dre - Still D.R.E.", ["31b95cc155c55b6a2cce84adf19c033cf382c85745ee064f81fe2b68e3cbb6b4", "https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/27/6b/4c/276b4c69-99cb-6209-2fd8-3edd17ccfd06/00602517641228.rgb.jpg/100x100bb.jpg", "Still DRE Dr Dre original audio"]],
  ["50 Cent - In Da Club", ["6006976cb4ae37ef6f64064ade16027edf72f9a8c9f6219500a257021f1a7621", "https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/6e/56/af/6e56af83-bdff-56c2-7c6a-b30cd0d356ce/06UMGIM08757.rgb.jpg/100x100bb.jpg", ""]],
  ["The Notorious B.I.G. - Hypnotize", ["304bd77610de85a1d7471a0698154df16eef9638aa6f3630ab487843041dad71", "https://is1-ssl.mzstatic.com/image/thumb/Features115/v4/08/66/e3/0866e3ef-c111-c0a2-f18e-a10035a5bb07/dj.hpsoegav.jpg/100x100bb.jpg", ""]],
  ["2Pac - California Love", ["a6aea75e485e343adff1f81c23dca47ea0779bf9ac30524739eca7b10e928074", "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/72/00/89/720089d8-c063-a323-e0cc-de921e50b968/00602527051789.rgb.jpg/100x100bb.jpg", "California Love 2Pac"]],
  ["Snoop Dogg - Gin and Juice", ["4d1baa73507dfd7443e29e17fcef74266e46f3f2443352556ee2a40f99eff69a", "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/59/5c/49/595c49ca-20af-1a27-3716-fe1fe481c45e/617513535860_cover.jpg/100x100bb.jpg", "Snoop Dogg Gin and Juice album"]],
  ["Warren G - Regulate", ["926fbe734b74e772627f9ad4771e65d209c1e2993774bf91a0019f8f7e6d820c", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/4e/12/21/4e12218c-ac16-1397-8114-5168147a408b/07UMGIM09531.rgb.jpg/100x100bb.jpg", "Warren G Nate Dogg Regulate album audio"]],
  ["Luis Fonsi - Despacito", ["202c9cb1d944676a77d6a25c1dad4f2bb88fba27c2dfdf9a03012a9c0ebd22e6", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/e2/ef/f0/e2eff0bc-c51d-7de5-9280-6891ddcee71b/18UMGIM85289.rgb.jpg/100x100bb.jpg", "Despacito Luis Fonsi Daddy Yankee"]],
  ["Bad Bunny - Callaíta", ["df5ececd225cbc84a770438db216f27c0a00b3214bea5355d89fefbf5c207ce9", "https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/3e/04/eb/3e04ebf6-370f-f59d-ec84-2c2643db92f1/196626945068.jpg/100x100bb.jpg", "Bad Bunny Tainy Callaita"]],
  ["Daddy Yankee - Con Calma", ["233f9006e7171e19f1d651df375a49aea5ebd72e2a51eec303632f63671c2a01", "https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/89/4e/ad/894eade7-f1d8-37bf-72f9-88c496eedfdd/19UMGIM00637.rgb.jpg/100x100bb.jpg", ""]],
  ["Don Omar - Dile", ["a1dc1b42649071febd36ab7c7c92baf8a11a1697d6defb4e0449e399b3032cdb", "https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/71/44/ab/7144ab43-17de-e8a2-fa09-21f333ec3485/06UMGIM15438.rgb.jpg/100x100bb.jpg", ""]],
  ["Daddy Yankee - Gasolina", ["f4286b170872ff7a8e89251c78b8601dbabb5746f60b3df12dc7137f693c4e4f", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/2f/66/f0/2f66f0f1-c3c2-9dc0-8391-04804cabc8cf/24CRGIM46808.rgb.jpg/100x100bb.jpg", ""]],
  ["J Balvin - Ginza", ["3156e1778131f191812d5e364310e14b6df08242959511017ace4d447782d6bd", "https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/b8/52/88/b85288bd-9be4-a69f-c3a9-8f333424d484/16UMGIM32608.rgb.jpg/100x100bb.jpg", ""]],
  ["Chase & Status - Baddadan", ["8270499b36563e6fa4690fcb39c4db488e8c21bebc67a5e0bac4a2fc402565ee", "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/c9/a6/bf/c9a6bf78-0584-4d07-2bf1-e4008d879a23/23UMGIM82278.rgb.jpg/100x100bb.jpg", ""]],
  ["Sub Focus - Rock It", ["9e0a17239ea418833ab16bfd9fc424a02cb60b250d802a8e2413f45ef90286f6", "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/a1/3e/01/a13e01bc-4bf8-b45f-e074-a98c3d9c074d/5024441884079.jpg/100x100bb.jpg", ""]],
  ["Wilkinson - Afterglow", ["681ea216b9417afb6711492086e060e206eb91eee6ae0b159442894d2a30468b", "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/a6/c2/dd/a6c2dd60-c59e-0633-5290-f299ab9e500a/19UMGIM81338.rgb.jpg/100x100bb.jpg", "Afterglow Wilkinson"]],
  ["Netsky - Come Alive", ["7ba8ff3ec0e13762ec9d49d386bded70ba3d4dd73c3a522e5c11d62ae826b728", "https://is1-ssl.mzstatic.com/image/thumb/Music/v4/95/e7/66/95e76643-2267-bc05-bc29-7670d48b97df/NHS211-Packshot-1440px.jpg/100x100bb.jpg", ""]],
  ["Pendulum - Watercolour", ["0f5bed3d4b84f58315056e5c59d69dd0083e6aa8a920c0753f223c1206c6ad32", "https://is1-ssl.mzstatic.com/image/thumb/Music/d4/48/7e/mzi.mcaysnnz.jpg/100x100bb.jpg", ""]],
  ["Sigma - Nobody to Love", ["201ba4ff86d7e597ed28db42821ec08d3bef2efb9ebdc2cfa542be37c8bc024d", "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/29/e6/d7/29e6d727-9365-61a1-e5c3-c622956b85e4/05037128006565.rgb.jpg/100x100bb.jpg", ""]],
]);

export function recordingFor({ artist, title }) {
  const row = recordings.get(artist + ' - ' + title);
  if (!row) return null;
  const [hash, thumbUrl, query] = row;
  return { hash, thumbUrl, query };
}
// Auditioned cues apply to just these bytes. Entry bars count from the
// measured downbeat. Exit seconds mark the start of the last transition.
const cues = new Map([
  ["0729f12b5fd0ba03727d71e6ba0c4c9cf4327724a6dfb0f7342f6e6d725adec9", { stemExit: 298.16 }], // One More Time
  ["9e0a17239ea418833ab16bfd9fc424a02cb60b250d802a8e2413f45ef90286f6", { drop: 41.58 }], // Rock It
  ["fd7d8a61f615cde1fe259445b63dd65e7a81f33fd2f3d0be358d2fd92fd35e81", { exit: 270.34, stemExit: 266.53 }], // Lady
  ["aa6c24e9969b78b4ed3c8ebac5684f79492565f046b516081a206be431068bfb", { entryBar: 20 }], // Lola’s Theme
  ["574422687d702c8122d61e5a4c3d1d8fbbb4dc8d88b03b94926cabf4b1b7c3b0", { entryBar: 0 }], // My Love
  ["1a1c80ae3f1be9ddcfd59bd552c42df2c5fcd756bed811aaa6e9748a0115f034", { entryBar: 3 }], // Ready for Your Love
  ["152b81ab115c2c29021c83e3856ce7a657837389a02fed3d3dfc3a634b348165", { entryBar: 4 }], // One Kiss
  ["e618d1df403065eb6da098c1ac2f8aeccb64ad8588f58ad5b7bd8f195a9ddf3d", { loopIntro: true }], // Losing It
  ["c5ef6a24ddace4db22989d54511aa49cd1fe2d0b0fe9e4e88146c584e1c8ad82", { earlyLead: true }], // Turn Off the Lights
  ["f7a5cfb378233be62c1f6770ffed8a616a7dec73612aef2e6253d64cac627bcf", { exit: 225.52, dry: true }], // Just Dance
  ["1bdcea8c32995ed897cfb540a166273e8f553eb352df0e04d6604b6951f4fbf5", { dry: true }], // Can’t Get You Out of My Head
  ["a0bafc2ab023e8d8105661ccd930ec78a7e91ca32b887d8ffc6a361c74173740", { stemExit: 192.428 }], // We Found Love
  ["b1b359780b4a42d1f4150c2552db2cdba660c7f70dd34f966323760ea26b1bd6", { exit: 223.24 }], // Firework
  ["31b95cc155c55b6a2cce84adf19c033cf382c85745ee064f81fe2b68e3cbb6b4", { dry: true }], // Still D.R.E.
  ["304bd77610de85a1d7471a0698154df16eef9638aa6f3630ab487843041dad71", { exit: 197.22, dry: true }], // Hypnotize
  ["4d1baa73507dfd7443e29e17fcef74266e46f3f2443352556ee2a40f99eff69a", { exit: 208.55, dry: true }], // Gin and Juice
  ["202c9cb1d944676a77d6a25c1dad4f2bb88fba27c2dfdf9a03012a9c0ebd22e6", { exit: 222.7, dry: true }], // Despacito
  ["df5ececd225cbc84a770438db216f27c0a00b3214bea5355d89fefbf5c207ce9", { dry: true }], // Callaíta
  ["233f9006e7171e19f1d651df375a49aea5ebd72e2a51eec303632f63671c2a01", { entry: 5.68, exit: 151.1, dry: true }], // Con Calma
  ["f4286b170872ff7a8e89251c78b8601dbabb5746f60b3df12dc7137f693c4e4f", { dry: true }], // Gasolina
  ["8270499b36563e6fa4690fcb39c4db488e8c21bebc67a5e0bac4a2fc402565ee", { dry: true }], // Baddadan
]);

export const cuesFor = (hash) => cues.get(hash) || {};
