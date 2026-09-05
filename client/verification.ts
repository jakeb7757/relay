import type {VerificationRequest} from 'matrix-js-sdk/lib/crypto-api';
export async function beginVerification(pending:Promise<VerificationRequest>){
 const request=await pending;
 window.dispatchEvent(new CustomEvent('relay-verification',{detail:request}));
}
