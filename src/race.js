// Race management: checkpoints, laps, positions, timing, wrong-way detection.

export class Race {
  constructor(track, cars, laps) {
    this.track = track;
    this.cars = cars;
    this.laps = laps;
    this.time = 0;
    this.running = false;
    this.finishOrder = [];
    for (const c of cars) {
      c.lap = 0;
      c.nextCP = 0;
      c.finished = false;
      c.finishTime = Infinity;
      c.lapTimes = [];
      c.lapStart = 0;
      c.prevT = c.trackT;
      c.wrongWayT = 0;
      c.wrongWay = false;
      c.place = 0;
    }
    this.order = cars.slice();
  }

  progressOf(car) {
    const L = this.track.L;
    if (car.finished) return this.laps * L + 1000 - this.finishOrder.indexOf(car);
    const t = car.trackT;
    const local = car.nextCP === 0 && t > L / 2 ? t - L : t;
    return car.lap * L + local;
  }

  positionOf(car) {
    return this.order.indexOf(car) + 1;
  }

  update(dt) {
    if (!this.running) return [];
    this.time += dt;
    const L = this.track.L;
    const cps = this.track.checkpoints;
    const events = [];
    for (const car of this.cars) {
      const t = car.trackT;
      const prev = car.prevT;
      let d = t - prev;
      if (d > L / 2) d -= L;
      if (d < -L / 2) d += L;
      if (!car.finished) {
        // checkpoints
        if (car.nextCP < cps.length) {
          const cp = cps[car.nextCP];
          if (d > 0 && prev < cp && t >= cp && t - prev < L / 2) car.nextCP++;
        }
        // finish line
        if (d > 0 && prev > L * 0.7 && t < L * 0.3) {
          if (car.nextCP >= cps.length) {
            car.lap++;
            car.nextCP = 0;
            const lt = this.time - car.lapStart;
            car.lapTimes.push(lt);
            car.lapStart = this.time;
            if (car.lap >= this.laps) {
              car.finished = true;
              car.finishTime = this.time;
              this.finishOrder.push(car);
              events.push({ type: 'finish', car });
            } else {
              events.push({ type: 'lap', car, lap: car.lap });
            }
          }
        }
        // wrong way
        const s = this.track.samples[car.trackIdx >= 0 ? car.trackIdx : 0];
        const dot = Math.sin(car.h) * s.fx + Math.cos(car.h) * s.fz;
        const movingBack = d < -0.01;
        if (!car.inShortcut && (dot < -0.35 || movingBack) && car.speed > 3) car.wrongWayT += dt;
        else car.wrongWayT = Math.max(0, car.wrongWayT - dt * 2);
        car.wrongWay = car.wrongWayT > 1.0;
      }
      car.prevT = t;
    }
    // standings
    this.order.sort((a, b) => this.progressOf(b) - this.progressOf(a));
    this.order.forEach((c, i) => { c.place = i + 1; });
    return events;
  }

  /** Final classification with estimated times for unfinished cars. */
  results() {
    const L = this.track.L;
    const rows = this.order.map((car) => {
      let time = car.finishTime;
      let estimated = false;
      if (!car.finished) {
        const prog = Math.max(1, this.progressOf(car));
        const avg = prog / Math.max(1, this.time);
        time = this.time + (this.laps * L - prog) / Math.max(avg, 5);
        estimated = true;
      }
      const best = car.lapTimes.length ? Math.min(...car.lapTimes) : Infinity;
      return { car, time, estimated, best };
    });
    rows.sort((a, b) => a.time - b.time);
    return rows;
  }
}
