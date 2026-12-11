vim.keymap.set("i", "<c-k>", "<up>")
vim.keymap.set("i", "<c-j>", "<down>")
vim.keymap.set("i", "<c-h>", "<left>")
vim.keymap.set("i", "<c-l>", "<right>")
-- Force-reload the current buffer from disk with :e!, discarding unsaved changes
vim.keymap.set("n", "<leader>r", "<cmd>e!<cr>", { desc = "Reload file from disk" })
