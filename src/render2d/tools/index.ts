/** Imports every tool module so it registers itself. Each agent adds one line per tool file. */
// Drawing tools (agent A)
import './draw';
// Modify tools (agent B)
import './modify';
// Measure / dimension / calibrate tools (agent C)
import './measure';
// Route tool (route agent)
import './route';
export {};
