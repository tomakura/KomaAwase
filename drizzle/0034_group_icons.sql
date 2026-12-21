CREATE TABLE `group_photos` (
	`group_id` text PRIMARY KEY NOT NULL,
	`jpeg` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `friend_groups`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `friend_groups` ADD `icon` text;