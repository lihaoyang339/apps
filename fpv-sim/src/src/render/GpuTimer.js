// GPU section timing with EXT_disjoint_timer_query_webgl2. Queries are read back
// asynchronously a few frames later (never stalls the pipeline). Sections must not nest.

export class GpuTimer {
  constructor(gl) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.supported = !!this.ext;
    this.enabled = this.supported;
    this.pool = [];
    this.pending = [];      // [{ frame, sections: [{ name, query }] }]
    this.current = null;
    this.open = null;
    this.frame = 0;
    this.last = {};         // name -> ms (latest completed frame)
    this.avg = {};          // name -> exponential moving average ms
    this.lastTotal = 0;
    this.avgTotal = 0;
    this.history = [];      // completed frame totals, for benchmarks
  }

  _query() { return this.pool.pop() || this.gl.createQuery(); }

  beginFrame() {
    if (!this.enabled) return;
    this._collect();
    this.current = { frame: this.frame++, sections: [] };
  }

  begin(name) {
    if (!this.enabled || !this.current) return;
    if (this.open) this.end();
    const q = this._query();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open = { name, query: q };
  }

  end() {
    if (!this.open) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.current.sections.push(this.open);
    this.open = null;
  }

  endFrame() {
    if (!this.enabled || !this.current) return;
    this.end();
    this.pending.push(this.current);
    this.current = null;
    if (this.pending.length > 8) {
      // results never arrived (context busy): recycle the oldest to bound memory
      const f = this.pending.shift();
      for (const s of f.sections) this.pool.push(s.query);
    }
  }

  _collect() {
    const gl = this.gl;
    while (this.pending.length) {
      const f = this.pending[0];
      const lastQ = f.sections[f.sections.length - 1];
      if (lastQ && !gl.getQueryParameter(lastQ.query, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
      let total = 0;
      const res = {};
      for (const s of f.sections) {
        const ns = gl.getQueryParameter(s.query, gl.QUERY_RESULT);
        this.pool.push(s.query);
        const ms = ns / 1e6;
        res[s.name] = (res[s.name] || 0) + ms;
        total += ms;
      }
      if (disjoint) continue;
      this.last = res;
      this.lastTotal = total;
      for (const [k, v] of Object.entries(res)) this.avg[k] = this.avg[k] === undefined ? v : this.avg[k] * 0.9 + v * 0.1;
      this.avgTotal = this.avgTotal ? this.avgTotal * 0.9 + total * 0.1 : total;
      this.history.push(total);
      if (this.history.length > 2000) this.history.splice(0, 1000);
    }
  }
}
