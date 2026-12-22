/* Director Mode projects. Each is a module whose default export takes (Director, options), builds a film and renders it. */
export const PROJECTS = [
  { id: "chromebook-trailer", title: "Chromebook Trailer", format: "9:16" },
  { id: "example-orbit", title: "Example: host and car orbit", format: "16:9" },
  { id: "example-film", title: "Example: a ray traced film in two shapes", format: "wide + 9:16" },
  { id: "example-json", title: "Example: JSON project", format: "16:9", json: true }
];
