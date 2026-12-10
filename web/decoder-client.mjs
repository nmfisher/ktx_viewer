export class Decoder {
  constructor() {
    this.worker = new Worker(new URL('./decoder-worker.mjs', import.meta.url), {type:'module'});
    this.pending = new Map(); this.next = 0;
    this.worker.onmessage = ({data}) => {
      const request = this.pending.get(data.id); if (!request) return;
      this.pending.delete(data.id);
      if (data.error) request.reject(new Error(data.error)); else request.resolve(data.result);
    };
    this.worker.onerror = event => this.close(new Error(event.message || 'Decoder worker failed.'));
  }
  request(action, values = {}, transfer = []) {
    return new Promise((resolve,reject) => {
      const id = ++this.next; this.pending.set(id,{resolve,reject});
      this.worker.postMessage({id,action,...values},transfer);
    });
  }
  close(error = new DOMException('Cancelled','AbortError')) {
    this.worker.terminate();
    for (const {reject} of this.pending.values()) reject(error);
    this.pending.clear();
  }
}
