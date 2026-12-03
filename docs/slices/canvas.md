# canvas (⌘3): the Board and its Table

> The screen is already designed: its layout is in this slice's index.tsx with SAMPLE data, and docs/screens.md and docs/look.md say what it shows, in plain words a 12-year-old knows. Where this file describes the screen differently, the designed screen wins. Use this file for what happens behind it: the data, the AI calls, the rules and the tests. Features this file lists that the designed screen does not show yet go behind a helper in the Dock or into a deeper Page, never as a second big thing.

Question: "How does this campaign fit together, and what do we make from it?"
Goal line: drop ideas, Swipes and Drafts on an open Board, connect them, flip the same cards into a Table, and make many posts at once, but only after three samples look right.

## Board
- An open canvas with pan (drag empty space or hold Space) and zoom (pinch, ⌘ scroll), no new libraries. Boards per Brand.
- Cards: note, Swipe (from the swipes tables when they exist), Draft, picture, link. Drag to move, drag from a card's edge to another card to connect them (a Story thread), double-click to edit, Delete to remove, ⌘Z to undo the last move or delete.
- "Write from this": on a selected card, `askJson` uses the card, every card connected to it and the Lore, and adds a new Draft card (also a waiting Draft in core).
- Positions and lines are saved as you go.

## Table
- The same cards as rows (T flips Board and Table). Columns: kind, title, text, Channel, Speaker, status. Edit a cell in place, paste many rows from a spreadsheet, add rows.
- Thousands of rows stay smooth (draw only the visible rows).
- "Make one for each row": the Sample-of-3. Lore makes three first and shows them side by side. Only after the person says they look right does it make the rest, a few at a time, each a waiting Draft. Anything that would spend money stops at the same gate. A stop button works at any moment.

## Tests
Graph edits (move, connect, delete, undo), the Sample-of-3 steps (cannot skip to bulk, stop works), visible-row math, paste parsing.
