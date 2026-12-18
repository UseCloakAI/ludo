// Scene choices use the same focus / friendly / alternate controls as StreetLife.
// Each row supplies a place, a preferred shift and the consequences of both answers.
const stories = [
  ["breakfast","tideline","morning","My food cart needs a name. What's going to stop traffic?","Eggs on Wheels","Brake for Bacon","That's the one. I'll put little tires on the eggs.","Perfect. The last sign just said Stop.",0,0],
  ["band","tideline","evening","Our drummer's late. Which song buys us ten minutes?","Slow ballad","Extended solo","Good call. Everybody get a lighter out.","I knew buying a second triangle would pay off."],
  ["film","tideline","afternoon","We're shooting a perfume ad. What's the scent of the Keys?","Salt and citrus","Hot asphalt","Classy! Here's your consultant fee.","That's disturbingly accurate. We'll call it Parking Lot.",15,5],
  ["tow","tideline","late","Flat tire. The rental came with a jack and no handle.","Call a tow ($10)","Lend a wrench","They'll be here in twenty. Thanks for covering it.","Fits like a glove. Hey, that was the handle!",-10,0],
  ["sunrise","beach","morning","My sunrise class is asleep. How do I wake them?","Gentle stretch","Seagull impression","One of them moved! We're getting somewhere.","That woke up the whole hotel."],
  ["kite","beach","afternoon","The wind's changed. Which way do I run?","Into the wind","Toward the pier","She's up! Take this, you saved our entry fee.","Right into a hot dog stand. Great.",8,0],
  ["cleanup","beach","lunch","Beach cleanup! Bottles or cans?","Sort bottles","Sort cans","We can reuse those. Here's your deposit.","That's a whole barbecue in aluminum.",6,4],
  ["postcard","pier","afternoon","Which picture should I mail my ex?","The sunset","The empty chair","That's kind. Suspiciously kind.","Magnificent. No caption needed."],
  ["bait","pier","morning","First customer of the day. What'll the fish bite?","Shrimp","Yesterday's pizza","Same as the tourists, then.","Great. The fish eat better than me."],
  ["lostdog","park","afternoon","My terrier only comes when I say the magic word.","Call Biscuit","Call Walkies","There he is! I owe you one.","That's somebody else's dog. Very friendly though.",12,0],
  ["chess","park","morning","My opponent went for coffee. What's my next move?","Castle","Take the queen","A safe king. Here's half the pot.","That's my queen, genius.",5,0],
  ["fountainfund","park","lunch","We're raising money to put a filter in the fountain.","Give $5","Ask why","Bless you. We're one step closer to clear water.","Some guy keeps using conditioner.",-5,0],
  ["statue","park","evening","I'm a living statue. What gives me away?","Your blinking","You're talking","I'll get sunglasses. Thanks.","Oh. That's a bigger problem."],
  ["choir","centralpark","afternoon","We need one more voice for the outdoor choir.","Sing bass","Sing high","The benches shook! You're in.","Every dog in the park joined in."],
  ["marathon","centralpark","morning","Quick! Which way do I point the runners?","Finish line","Breakfast tent","That's the last lap. Here's your volunteer voucher.","Record pace all of a sudden.",7,0],
  ["valet","downtown","evening","Five identical cars. How do I find the right one?","Check the plate","Try the radio","That's the one! Split the tip?","They all play the same station.",10,0],
  ["pitch","downtown","lunch","I'm selling bottled fog to investors. What do I call it?","Cloud Nine","Liquid Air","They're going to love it. Here's a royalty.","Sounds expensive. That's good.",10,5],
  ["briefcase","downtown","morning","Found a briefcase with a name on it. Who gets it?","Call the owner","Reception desk","She's downstairs! She left a reward.","Good idea. They'll log it.",12,0],
  ["taxi","downtown","late","The last taxi's here. Can I take it?","Give up the cab","Split the fare ($6)","Thank you. My shift starts in ten.","Six each. Deal.",0,-6],
  ["bouquet","midtown","evening","Anniversary emergency. Flowers or chocolates?","Flowers","Both ($8)","You're right. I'll pick the yellow ones.","You just saved my marriage.",0,-8],
  ["laundry","midtown","lunch","My laundry came out pink. Got any ideas?","Cold rinse","Sell it as art","Worth a try. You can have the spare quarters.","Limited edition! I like it.",2,0],
  ["bake","bellwether","morning","Neighborhood bake sale! Help fix the playground?","Buy a pie ($9)","Buy a cookie ($2)","Careful, the filling's still hot.","A cookie today, a swing tomorrow.",-9,-2],
  ["parade","bellwether","afternoon","Which float should lead the neighborhood parade?","Giant flamingo","Tiny tractor","Fine, but somebody else ducks the wires.","Finally, something that fits down the street."],
  ["vows","marina","evening","My wedding toast needs a nautical ending.","Smooth sailing","No refunds","Lovely. I can say that in front of her parents.","You know the groom, don't you?"],
  ["boat","marina","morning","Naming my new boat today. Any ideas?","Shore Leave","Pier Pressure","Nice. I'll pay you for that one.","My accountant just laughed. Sold.",10,10],
  ["rescue","marina","afternoon","My sunglasses fell off the dock. How do I get them back?","Pass the net","Offer a magnet","Got them! Here's a thank-you.","They're plastic. I like the optimism.",8,0],
  ["shift","port","late","Coffee run for the night crew. What's the order?","Extra strong","Decaf","Right. Nobody sleeps until the last truck leaves.","You trying to start a strike?"],
  ["manifest","port","morning","Nine crates per pallet, four pallets. How many labels?","36","32","Perfect. Clock yourself in for five minutes.","I'd better start counting again.",9,0],
  ["radio","port","evening","We're testing the harbor radio. How do I sound?","Clear","Like a toaster","Great. First time in a week.","I knew I should've dried it longer."],
  ["bird","sound","morning","What do we tell the birdwatchers about that noise?","Rare heron","Squeaky gate","They'll be here all week.","Fine. I'll oil the hinges."]
];

const STORY_PROPS = {
  breakfast: "cart", band: "guitar", film: "clapper", tow: "tire",
  sunrise: "mat", kite: "kite", cleanup: "cleanup", postcard: "easel",
  bait: "cooler", lostdog: "dog", chess: "chess", fountainfund: "jar",
  statue: "pedestal", choir: "musicstand", marathon: "cones", valet: "podium",
  pitch: "jar", briefcase: "briefcase", taxi: "luggage", bouquet: "flowers",
  laundry: "laundry", bake: "table", parade: "flamingo", vows: "podium",
  boat: "lifebuoy", rescue: "net", shift: "coffee", manifest: "crates",
  radio: "radio", bird: "tripod"
};

export const SIDE_STORIES = Object.fromEntries(stories.map(([id,area,period,line,a,b,yes,no,gain=0,alt=0]) => [id,{
  w:1, districts:[area], period, label:a, alternate:b, near:[line],
  prop:STORY_PROPS[id], look:id==="lostdog",
  choices:[[yes,gain],[no,alt]], end:"Thanks for stopping."
}]));
