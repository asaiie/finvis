import { ReactFlow, Background, BackgroundVariant, Controls } from '@xyflow/react'
import '@xyflow/react/dist/style.css'

export default function App() {
  return (
    <div className="canvas">
      <ReactFlow nodes={[]} edges={[]} minZoom={0.1} maxZoom={4} proOptions={{ hideAttribution: true }}>
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#d4d4d4" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  )
}
