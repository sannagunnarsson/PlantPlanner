import { registerTool } from '../registry';
import { createMeasureTool } from './measureTool';
import { createDimensionTool } from './dimensionTool';
import { createCalibrateTool } from './calibrateTool';

registerTool('measure', createMeasureTool);
registerTool('dimension', createDimensionTool);
registerTool('calibrate', createCalibrateTool);
