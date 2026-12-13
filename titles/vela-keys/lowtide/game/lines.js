/* Lines people say on the street. Ambient lines come from story/missions.json (ambient);
   the comebacks are for when you barge into someone. */
export const AMBIENT = [ { "d": "any", "t": "Garbage strike's on day nine. You can smell the whole city." }, { "d": "port", "t": "They're calling it Port Salt Commons. Nobody I know can afford common." }, { "d": "tideline", "t": "My cousin found a radar on the beach. He doesn't have a boat. He just has a radar now." }, { "d": "tideline", "t": "Don't park on Tideline after ten. Safety tows you, then sells you the tow." }, { "d": "park", "t": "That fountain hasn't run since I was in high school." }, { "d": "any", "t": "Is it hot, or is it me? It's both, isn't it." }, { "d": "causeway", "t": "Causeway's backed up. Somebody's fishing in the left lane." }, { "d": "midtown", "t": "Thirty years on this island. Been to the beach twice. Both times by accident." }, { "d": "downtown", "t": "Sunset was nice. I watched it on the hotel channel." }, { "d": "any", "t": "Pier's dark tonight. Bring a flashlight and a reason." } ];
export const BUMP = ["{Watch it, asshole.|Watch it.}", "Sidewalk is for walking.", "Easy. Nobody's chasing you.", "Seriously?", "Wow. Okay.", "You lose something?", "Some of us live here.", "{What the hell, man?|What the heck, man?}", "{Jesus Christ, look up.|Jeez, look up.}", "{Oh, fuck off.|Oh, come on.}"];

// shouted when something goes wrong nearby
export const PANIC = ["Gun! He's got a gun!", "Get down!", "Oh my God.", "Run!", "Somebody call the police!", "Not again. Not on this street.", "Move, move, move!", "I didn't see anything!", "Get inside!", "Are you out of your{ fucking|} mind?", "{Holy shit!|Holy cow!}", "{Oh hell no. Oh hell no.|Oh no. Oh no no no.}", "{Shit, shit, shit!|No, no, no!}"];
// pushed once too often
export const SHOVE = ["Back the {fuck|heck} off!", "Touch me again. I dare you.", "You got a{ fucking|} problem?", "Keep walking{, jackass|}.", "Watch your hands.", "Hey! Personal space!"];
// squaring up
export const FIGHT = ["Alright, you asked for it.", "Let's go, then!", "Oh, you want some?", "Come on, then{, you prick|}!", "Big{ fucking|} mistake.", "{Oh, it's on now, dumbass.|Oh, it's on now.}"];
// they won
export const WON = ["Stay{ the fuck|} down.", "That's what I thought{, dumbass|}.", "Don't get up.", "Next time, keep walking."];
// backing off
export const BACKOFF = ["Okay, okay! I'm going!", "You're out of your{ goddamn|} mind!", "Psycho!", "Somebody stop them!", "{Fuck this, I'm out!|Forget this, I'm out!}"];
// a fight on the street
export const BRAWL = ["Fight! Fight!", "Leave them alone!", "Somebody break it up!", "Whoa, whoa, whoa!", "Call the cops!", "{Oh shit, they're fighting!|Oh man, they're fighting!}"];
// a car's just hit someone
export const STRUCK = ["{Holy shit, they hit someone!|Oh my God, they hit someone!}", "Call an ambulance!", "Did you see that?", "Slow down, you{ fucking|} maniac!", "Somebody help!", "He came out of nowhere."];
// said with your gun in their face
export const HELD = ["{Shit. Okay. Easy.|Okay. Okay. Easy.}", "Take whatever you want.", "Please, I have kids.", "I'm going, I'm going."];
// shouted by someone who just woke up from being knocked out (calling for bystanders, never police)
export const WAKE_HELP = ["Help! Somebody help me!", "Hey! Over here—someone attacked me!", "Please! Somebody, help!", "Are you just gonna stand there?! Help me!", "Help! They knocked me out!"];
// nearby pedestrians reacting to a cry for help
export const HELP_RESPOND = ["Hey! What happened?!", "Are you alright?!", "Back off, psycho!", "Hey—leave them alone!", "Whoa, somebody's hurt!"];
