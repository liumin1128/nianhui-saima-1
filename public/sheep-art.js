// Transparent portraits rendered from the six race models, also served to
// low-power phones so they don't have to load the WebGL scene.
export function sheepArt(team) {
  return `<img class="portrait" src="/art/lamb-${team.id}.webp" alt="" draggable="false">`;
}
