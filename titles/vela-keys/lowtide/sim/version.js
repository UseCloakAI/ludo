/* Which build this is. Client and server come from the same commit and only talk to each other when this matches; the
   packager (tools/build_vela.py) stamps it. Unpackaged copies are all "dev". */
export const VERSION = "dev";
