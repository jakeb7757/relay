import type {Config} from './config.js';
export class ServiceError extends Error { constructor(public status: number, message: string) {super(message);} }
export function synapseApi(config: Config) {
  return async (path: string, method = 'GET', body?: unknown, token = config.adminToken): Promise<any> => {
    const response = await fetch(config.synapse + path, {method, headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},
      body:body === undefined ? undefined : JSON.stringify(body), redirect:'error', signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw new ServiceError(response.status >= 500 ? 503 : response.status, 'Homeserver request failed');
    return response.json();
  };
}
