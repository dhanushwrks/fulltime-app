function roundRobin(teamIds, legs) {
  const ids = [...teamIds];
  if (ids.length < 2 || legs < 1) return [];
  if (ids.length % 2 === 1) ids.push(null);
  const count = ids.length;
  const roundsPerLeg = count - 1;
  const half = count / 2;
  const fixtures = [];
  let ring = [...ids];
  for (let leg = 0; leg < legs; leg += 1) {
    for (let round = 0; round < roundsPerLeg; round += 1) {
      for (let index = 0; index < half; index += 1) {
        let home = ring[index];
        let away = ring[count - 1 - index];
        if (leg % 2 === 1) {
          const swap = home;
          home = away;
          away = swap;
        }
        if (home != null && away != null) {
          fixtures.push({
            round: leg * roundsPerLeg + round + 1,
            home,
            away
          });
        }
      }
      const fixed = ring[0];
      const rest = ring.slice(1);
      const moved = rest.pop();
      if (moved !== void 0) rest.unshift(moved);
      ring = [fixed, ...rest];
    }
  }
  return fixtures;
}
function knockoutRound(teamIds) {
  const fixtures = [];
  for (let index = 0; index < teamIds.length; index += 2) {
    const home = teamIds[index];
    const away = teamIds[index + 1];
    if (home == null || away == null) continue;
    fixtures.push({ round: 1, home, away });
  }
  return fixtures;
}
export {
  knockoutRound,
  roundRobin
};
