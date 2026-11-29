import type { LocaleBundle } from '../index';
import route from './route'; // route tool keys (route agent)

const bundle: LocaleBundle = {
  sv: {
    'net.issue.port-missing': 'Ledningen refererar till en anslutningspunkt ({ends}) som inte längre finns.',
    'net.issue.port-network': 'Ledningens nät ({network}) är inte kompatibelt med anslutningen {ports}.',
    'net.issue.port-direction': 'Två anslutningar med samma flödesriktning ({flow}) är kopplade: {from} och {to}.',
    'net.issue.diameter-mismatch': 'Ledningens diameter {routeMm} mm skiljer sig från anslutningens ({portMm} mm).',
    'net.issue.endpoint-detached': 'Ledningens ände ({ends}) ligger {distMm} mm från sin anslutningspunkt.',
    'net.issue.obstacle': 'Ledningen går genom {obstacle}.',
    'net.issue.opening-clearance': 'Ledningen passerar en öppning med mindre än rörradie i spelrum.',
    'net.issue.route-crossing': 'Ledningen korsar {other} utan tillräckligt vertikalt avstånd.',
    'net.issue.inclination': 'Bränsleledningen lutar upp till {maxDeg}° (över {limitDeg}°). Skruvtransportörens lämplighet måste verifieras av tillverkaren.',
    'net.issue.flue-slope': 'Rökgasledningen lutar nedåt {deg}° bort från pannan. Lutning och kondensavledning måste verifieras.',
    'net.issue.feasibility-unverified': 'Endast geometrisk ledning: mekanisk/hydraulisk genomförbarhet är inte verifierad.',
  },
  en: {
    'net.issue.port-missing': 'The route refers to a port ({ends}) that no longer exists.',
    'net.issue.port-network': 'Route network ({network}) is not compatible with port {ports}.',
    'net.issue.port-direction': 'Two ports with the same flow direction ({flow}) are connected: {from} and {to}.',
    'net.issue.diameter-mismatch': 'Route diameter {routeMm} mm differs from the port diameter ({portMm} mm).',
    'net.issue.endpoint-detached': 'Route end ({ends}) is {distMm} mm from its port.',
    'net.issue.obstacle': 'The route passes through {obstacle}.',
    'net.issue.opening-clearance': 'The route passes through an opening with less than pipe-radius clearance.',
    'net.issue.route-crossing': 'The route crosses {other} without enough vertical separation.',
    'net.issue.inclination': 'Fuel route slopes up to {maxDeg}° (above {limitDeg}°). Screw conveyor feasibility must be verified by the manufacturer.',
    'net.issue.flue-slope': 'Flue-gas route slopes down {deg}° away from the boiler. Slope and condensate drainage must be verified.',
    'net.issue.feasibility-unverified': 'Geometric route only: mechanical/hydraulic feasibility is not verified.',
  },
};
Object.assign(bundle.sv, route.sv); // route agent
Object.assign(bundle.en, route.en);
export default bundle;
